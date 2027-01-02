import { z } from 'zod'
import { paymentApiContract } from '../../../contracts/payments/payment-api.schema.js'
import { createCrudRoutes } from '../../shared/http/crud-routes.js'
import { requireStaffId } from '../../shared/http/session-actor.js'
import { ApiHandler } from '../../shared/http/api-handler.js'
import type { GatewayModuleRoutes } from '../../shared/http/gateway.types.js'
import { created, ok } from '../../shared/http/response.js'
import type { ApiRowFromFieldMap, RepositoryTransformer } from '../../shared/repositories/base.repository.js'
import type { SheetRepositoryContract } from '../../shared/repositories/sheet-repository.contract.js'
import { ReadQueryDTO } from '../../shared/dtos/read-query.dto.js'
import { ApiError } from '../../shared/http/api-error.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import { Mapper } from '../../shared/repositories/base.repository.js'
import { BaseCrudService, mapDbRowToApi } from '../../shared/services/base-crud.service.js'
import { formatBangkokTimestamp } from '../../shared/utils/bangkok-timestamp.js'
import { sheetTimestamp } from '../../shared/utils/sheet-timestamp.js'
import { generateShortId } from '../../shared/utils/id.js'
import { paymentsRowSchema } from '../../sheets/Payments/Payments.db-contract.js'
import { getPaymentsRepository } from '../../sheets/Payments/Payments.repository.js'
import { isVerifiedDuplicate, withPaymentLock } from './payment-slip.service.js'

type PaymentsDbRow = z.infer<typeof paymentsRowSchema>
type PaymentRepository = Pick<SheetRepositoryContract<PaymentsDbRow>, 'read' | 'append' | 'update'> & {
  readFresh?: () => Promise<Array<Partial<PaymentsDbRow>>>
}

export const paymentFieldMap = {
  payment_id: 'paymentId',
  invoice_number: 'invoiceNumber',
  amount: 'amount',
  method: 'method',
  status: 'status',
  paid_at: 'paidAt',
  reference: 'reference',
  proof_url: 'proofUrl',
  slip_data: 'slipData',
  notes: 'notes',
  created_at: 'createdAt',
  created_by: 'createdBy',
  updated_at: 'updatedAt',
  updated_by: 'updatedBy',
  deleted_at: 'deletedAt',
  deleted_by: 'deletedBy',
} as const satisfies Record<keyof PaymentsDbRow & string, string>

type PaymentApiRow = ApiRowFromFieldMap<PaymentsDbRow, typeof paymentFieldMap>
type PaymentListQuery = z.infer<typeof paymentApiContract.query.list>
type PaymentCreate = z.infer<typeof paymentApiContract.request.create>
type PaymentResponse = z.infer<typeof paymentApiContract.response.create>
type PaymentReview = z.infer<typeof paymentApiContract.request.update>
type PaymentReviewResponse = z.infer<typeof paymentApiContract.response.update>

const NOTE_SEPARATOR = ' | '

function blankTextToNull(response: unknown): unknown {
  if (response === null || typeof response !== 'object' || Array.isArray(response)) return response
  const row = { ...response } as Record<string, unknown>
  for (const column of ['reference', 'proof_url', 'notes', 'paid_at']) {
    if (row[column] === '') row[column] = null
  }
  return row
}

const transformer: RepositoryTransformer = { response: blankTextToNull }

// Keep the existing note (e.g. a slip-verifier code) and append the staff note after it.
function appendNote(existing: unknown, note: string | null): string | undefined {
  if (note === null) return undefined
  const current = typeof existing === 'string' ? existing.trim() : ''
  return current ? `${current}${NOTE_SEPARATOR}${note}` : note
}

export interface PaymentServiceOptions {
  repository?: PaymentRepository
  locked?: typeof withPaymentLock
  now?: () => Date
  generateId?: () => string
}

export class PaymentService extends BaseCrudService<
  PaymentApiRow, PaymentListQuery, PaymentCreate, PaymentReview,
  PaymentResponse, never, PaymentResponse, PaymentReviewResponse,
  PaymentsDbRow, typeof paymentFieldMap
> {
  private readonly repository: PaymentRepository | (() => PaymentRepository)
  private readonly reviewMapper = new Mapper(paymentFieldMap)
  private readonly locked: typeof withPaymentLock
  private readonly now: () => Date
  private readonly generateId: () => string

  constructor(input: PaymentServiceOptions = {}) {
    super({
      repository: input.repository ?? getPaymentsRepository,
      api: paymentApiContract,
      searchFields: [],
      fieldMap: paymentFieldMap,
      transformer,
    })
    this.repository = input.repository ?? getPaymentsRepository
    this.locked = input.locked ?? withPaymentLock
    this.now = input.now ?? (() => new Date())
    this.generateId = input.generateId ?? (() => generateShortId('PAY-'))
  }

  override async create(payload: unknown, staffId?: string): Promise<PaymentResponse> {
    if (!staffId) throw ApiError.unauthorized()
    const data = parseOrThrow(paymentApiContract.request.create, payload)
    const prepared = this.preparePaymentCreate(data, staffId)
    const repository = typeof this.repository === 'function' ? this.repository() : this.repository
    const dbRow = this.reviewMapper.toDb<Partial<PaymentsDbRow>>(prepared)
    const row = await (data.amount > 0 && data.reference ? this.locked(async () => {
      const rows = await (repository.readFresh?.() ?? repository.read())
      if (isVerifiedDuplicate(rows, dbRow)) throw ApiError.conflict('Payment reference is already verified')
      return repository.append(dbRow)
    }) : repository.append(dbRow))
    const apiRow = mapDbRowToApi(blankTextToNull(row) as Record<string, unknown>, this.reviewMapper, {})
    return Object.fromEntries(Object.keys(paymentApiContract.response.create.shape).map(field => [field, apiRow[field]])) as PaymentResponse
  }

  private preparePaymentCreate(data: PaymentCreate, staffId: string): PaymentCreate & {
    paymentId: string
    status: 'VERIFIED'
    createdAt: string
    createdBy: string
    slipData: null
    updatedAt: null
    updatedBy: null
    deletedAt: null
    deletedBy: null
  } {
    const timestamp = formatBangkokTimestamp(this.now())
    return {
      ...data,
      paymentId: this.generateId(),
      status: 'VERIFIED',
      paidAt: data.paidAt ?? timestamp,
      createdAt: timestamp,
      createdBy: staffId,
      slipData: null,
      updatedAt: null,
      updatedBy: null,
      deletedAt: null,
      deletedBy: null,
    }
  }

  override async update(id: string, payload: unknown, staffId?: string): Promise<PaymentReviewResponse> {
    if (!staffId) throw ApiError.unauthorized()
    const paymentId = id.trim()
    if (paymentId === '') throw ApiError.badRequest('id is required')
    const review = parseOrThrow(paymentApiContract.request.update, payload)

    const repository = typeof this.repository === 'function' ? this.repository() : this.repository
    return this.locked(async () => {
      const allRows = await repository.readFresh?.() ?? null
      const rows = allRows?.filter(row => row.payment_id === paymentId && !row.deleted_at)
        ?? await repository.read(ReadQueryDTO.fromId<Partial<PaymentsDbRow>>(paymentId))
      return this.reviewPayment(repository, paymentId, rows, allRows, review, staffId)
    })
  }

  private async reviewPayment(repository: Pick<SheetRepositoryContract<PaymentsDbRow>, 'update'>,
    paymentId: string, rows: Partial<PaymentsDbRow>[], allRows: Partial<PaymentsDbRow>[] | null,
    review: PaymentReview, staffId: string): Promise<PaymentReviewResponse> {
    if (rows.length === 0) throw ApiError.notFound(`Payment '${paymentId}' not found`)
    if (rows.length > 1) throw ApiError.conflict(`Payment '${paymentId}' resolved to multiple rows`)
    const existing = rows[0]
    if (existing.status !== 'PENDING') {
      throw ApiError.conflict(`Only a PENDING payment can be reviewed; this one is ${String(existing.status)}`)
    }

    if (review.action === 'VERIFY' && allRows && isVerifiedDuplicate(allRows, existing)) {
      throw ApiError.conflict('This transfer is already verified')
    }
    const timestamp = formatBangkokTimestamp(this.now())
    const notes = appendNote(existing.notes, review.notes)
    const patch: Partial<PaymentsDbRow> = review.action === 'VERIFY'
      ? {
          status: 'VERIFIED',
          amount: review.amount,
          paid_at: review.paidAt ?? sheetTimestamp(existing.paid_at) ?? timestamp,
        }
      : { status: 'FAILED' }
    if (notes !== undefined) patch.notes = notes
    patch.updated_at = timestamp
    patch.updated_by = staffId

    const updated = await repository.update(paymentId, patch)
    const apiRow = mapDbRowToApi(blankTextToNull(updated) as Record<string, unknown>, this.reviewMapper, {})
    const response: Record<string, unknown> = {}
    for (const field of Object.keys(paymentApiContract.response.update.shape)) {
      response[field] = apiRow[field]
    }
    return response as PaymentReviewResponse
  }
}

export const paymentService = new PaymentService()
export function createPaymentRoutes(service: PaymentService): GatewayModuleRoutes {
  const crudRoutes = createCrudRoutes(service, paymentApiContract)
  return {
    collection: new ApiHandler({
      GET: req => crudRoutes.collection.handleRequest(req),
      POST: async req => created(await service.create(req.body, requireStaffId(req))),
    }),
    item: new ApiHandler({
      PATCH: async req => ok(await service.update(req.params.id!, req.body, requireStaffId(req))),
    }),
  }
}

export const paymentRoutes = createPaymentRoutes(paymentService)
