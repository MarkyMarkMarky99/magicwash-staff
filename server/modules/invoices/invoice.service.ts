import { randomInt } from 'node:crypto'
import type { z } from 'zod'
import {
  invoiceApiContract,
  invoiceCreateSchema,
  invoiceDraftWriteSchema,
  type InvoiceDraftWriteRequest,
  type InvoiceDraftWriteResponse,
  type InvoiceDraftDeleteResponse,
  type InvoiceDraftApproveResponse,
  invoiceItemListQuerySchema,
  invoiceItemListResponseSchema,
  invoiceStatusUpdateSchema,
  type CreateInvoiceResponse,
  type InvoiceAdjustmentInput,
  type UpdateInvoiceResponse,
} from '../../../contracts/invoices/invoice-api.schema.js'
import {
  computeInvoiceLine,
  computeInvoiceTotal,
  roundMoney,
  type CalculatorAdjustment,
} from '../../../shared/utils/invoice-calculator.js'
import { bangkokToday } from '../../../shared/utils/bangkok-datetime.js'
import { generateShortId } from '../../../shared/utils/id.js'
import { getInvoicesRepository } from '../../sheets/Invoices/Invoices.repository.js'
import { invoicesRowSchema } from '../../sheets/Invoices/Invoices.db-contract.js'
import { getInvoiceItemsRepository } from '../../sheets/InvoiceItems/InvoiceItems.repository.js'
import { invoiceItemsRowSchema } from '../../sheets/InvoiceItems/InvoiceItems.db-contract.js'
import { getPaymentsRepository } from '../../sheets/Payments/Payments.repository.js'
import { paymentsRowSchema } from '../../sheets/Payments/Payments.db-contract.js'
import { getOrderFormRepository } from '../../sheets/OrderForm/OrderForm.repository.js'
import { orderFormRowSchema } from '../../sheets/OrderForm/OrderForm.db-contract.js'
import { getOrderItemFormsRepository } from '../../sheets/OrderItemForms/OrderItemForms.repository.js'
import type { orderItemFormsRowSchema } from '../../sheets/OrderItemForms/OrderItemForms.db-contract.js'
import { syncInvoiceView as defaultSyncInvoiceView } from './invoice-view-sync-client.js'
import type { InvoiceViewSyncResult } from './invoice-view-sync-client.js'
import { classifySheetWriteFailure } from '../../shared/repositories/write-failure.js'
import { formatBangkokTimestamp } from '../../shared/utils/bangkok-timestamp.js'
import { ReadQueryDTO } from '../../shared/dtos/read-query.dto.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import { ApiError } from '../../shared/http/api-error.js'
import type { ApiQueryParams } from '../../shared/http/api-handler.js'

type InvoicesDbRow = z.infer<typeof invoicesRowSchema>
type InvoiceItemsDbRow = z.infer<typeof invoiceItemsRowSchema>
type PaymentsDbRow = z.infer<typeof paymentsRowSchema>
type OrderFormDbRow = z.infer<typeof orderFormRowSchema>
type OrderItemDbRow = z.infer<typeof orderItemFormsRowSchema>

export const invoicesFieldMap = {
  invoice_number: 'invoiceNumber',
  status: 'status',
  billing_type: 'billingType',
  billing_period_start: 'billingPeriodStart',
  billing_period_end: 'billingPeriodEnd',
  issued_date: 'issuedDate',
  due_date: 'dueDate',
  customer_id: 'customerId',
  customer: 'customer',
  adjustments: 'adjustments',
  created_by: 'createdBy',
  created_at: 'createdAt',
  updated_at: 'updatedAt',
  updated_by: 'updatedBy',
  deleted_at: 'deletedAt',
  deleted_by: 'deletedBy',
} as const satisfies Record<keyof InvoicesDbRow & string, string>

export const invoiceItemsFieldMap = {
  invoice_number: 'invoiceNumber',
  invoice_item_id: 'invoiceItemId',
  item_no: 'itemNo',
  source_order_id: 'sourceOrderId',
  source_item_id: 'sourceItemId',
  sku: 'sku',
  service_type: 'serviceType',
  description: 'description',
  quantity: 'quantity',
  unit: 'unit',
  unit_price: 'unitPrice',
  subtotal: 'subtotal',
  adjustments: 'adjustments',
  net_total: 'netTotal',
} as const satisfies Record<keyof InvoiceItemsDbRow & string, string>

export const orderFormFieldMap = {
  id: 'id',
  order_number: 'orderNumber',
  customer_id: 'customerId',
  received_date: 'receivedDate',
  due_date: 'dueDate',
  service_type: 'serviceType',
  status: 'status',
  quantity: 'quantity',
  hangers: 'hangers',
  bags: 'bags',
  hangers_image: 'hangersImage',
  bags_image: 'bagsImage',
  form_image: 'formImage',
  note: 'note',
  timestamp: 'timestamp',
  created_by: 'createdBy',
  updated_at: 'updatedAt',
  updated_by: 'updatedBy',
  invoice_id: 'invoiceId',
  order_name: 'orderName',
  order_description: 'orderDescription',
} as const satisfies Record<keyof OrderFormDbRow & string, string>

function defaultGenerateItemId(): string {
  return generateShortId()
}

/** Safe to drop `refSource`/`refCode` only when BOTH are absent — the API
 *  schema refines that one is never sent without the other. */
type InvoiceDbAdjustment = Omit<InvoiceAdjustmentInput, 'refSource' | 'refCode'> & {
  ref_source?: string
  ref_code?: string
}

function toDbAdjustment(adjustment: InvoiceAdjustmentInput): InvoiceDbAdjustment {
  return {
    label: adjustment.label,
    calculation: adjustment.calculation,
    value: adjustment.value,
    ...(adjustment.refSource !== undefined ? { ref_source: adjustment.refSource } : {}),
    ...(adjustment.refCode !== undefined ? { ref_code: adjustment.refCode } : {}),
  }
}

/** Minimal ports `InvoiceService` depends on — real `SheetRepository` instances
 * satisfy these structurally; tests inject fakes that record calls without
 * needing to extend the repository or mock `fetch`. */
export interface InvoiceHeaderPort {
  read(query?: ReadQueryDTO<Partial<InvoicesDbRow>>): Promise<Array<Partial<InvoicesDbRow>>>
  append(data: Partial<InvoicesDbRow>): Promise<unknown>
  update(keyValue: string, patch: Partial<InvoicesDbRow>): Promise<unknown>
  readFresh(): Promise<Array<Partial<InvoicesDbRow>>>
}
export interface InvoiceItemWriter {
  batchAppend(rows: Array<Partial<InvoiceItemsDbRow>>): Promise<unknown[]>
  readFresh(): Promise<Array<Partial<InvoiceItemsDbRow>>>
  deleteByInvoiceNumber(invoiceNumber: string): Promise<void>
}
export interface InvoiceItemReader {
  read(): Promise<Array<Partial<InvoiceItemsDbRow>>>
}
export interface PaymentReader {
  read(): Promise<Array<Partial<PaymentsDbRow>>>
}
export interface OrderFormWriter {
  update(id: string, data: Partial<OrderFormDbRow>): Promise<unknown>
}
interface OrderItemReader {
  read(query: ReadQueryDTO<Partial<OrderItemDbRow>>): Promise<Array<Partial<OrderItemDbRow>>>
}
export type ViewSyncFn = (invoiceNumber: string) => Promise<InvoiceViewSyncResult>
export interface InvoiceViewReader {
  read(query?: unknown): Promise<Array<Partial<Record<string, unknown>>>>
}

type InvoiceListQuery = z.infer<typeof invoiceApiContract.query.list>
type InvoiceListResponse = z.infer<typeof invoiceApiContract.response.list>
type InvoiceDetailResponse = z.infer<typeof invoiceApiContract.response.detail>
type InvoiceItemListResponse = z.infer<typeof invoiceItemListResponseSchema>

export interface InvoiceListResult<TItem = InvoiceListResponse> {
  items: TItem[]
  pagination: {
    total: number
    page: number
    perPage: number
    totalPages: number
  }
}

function paginateInvoiceRows<TItem>(rows: TItem[], page: number, perPage: number): InvoiceListResult<TItem> {
  const total = rows.length
  const start = (page - 1) * perPage
  return {
    items: rows.slice(start, start + perPage),
    pagination: { total, page, perPage, totalPages: Math.ceil(total / perPage) },
  }
}

type JsonRecord = Record<string, unknown>

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function trimmedCellText(value: unknown): string {
  return String(value ?? '').trim()
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

const GVIZ_DATE_PATTERN = /^Date\((\d{4}),(\d{1,2}),(\d{1,2})(?:,(\d{1,2}),(\d{1,2}),(\d{1,2}))?\)$/

function gvizDateParts(value: unknown): string[] | null {
  const match = typeof value === 'string' ? GVIZ_DATE_PATTERN.exec(value) : null
  if (!match) return null
  const [, year, month, day, hour = '0', minute = '0', second = '0'] = match
  const pad = (part: string | number) => String(part).padStart(2, '0')
  return [year!, pad(Number(month) + 1), pad(day!), pad(hour), pad(minute), pad(second)]
}

function asDate(value: unknown): string {
  const parts = gvizDateParts(value)
  return parts ? parts.slice(0, 3).join('-') : asString(value)
}

function asNullableDate(value: unknown): string | null {
  return asDate(value) || null
}

function asNullableDateTime(value: unknown): string | null {
  const parts = gvizDateParts(value)
  return parts ? `${parts.slice(0, 3).join('-')} ${parts.slice(3).join(':')}` : asNullableString(value)
}

function parseJsonRecord(value: unknown): JsonRecord {
  if (typeof value !== 'string' || value.trim() === '') return {}
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as JsonRecord : {}
  } catch {
    return {}
  }
}

function parseJsonArray(value: unknown): unknown[] {
  if (typeof value !== 'string' || value.trim() === '') return []
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function mapAdjustment(value: unknown): InvoiceDetailResponse['adjustments'][number] {
  const adjustment = value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : {}
  return {
    label: asNullableString(adjustment.label),
    calculation: asNullableString(adjustment.calculation),
    value: typeof adjustment.value === 'number' ? adjustment.value : null,
    refSource: asNullableString(adjustment.ref_source ?? adjustment.refSource),
    refCode: asNullableString(adjustment.ref_code ?? adjustment.refCode),
  }
}

function calculatorAdjustments(
  adjustments: InvoiceDetailResponse['adjustments'],
): CalculatorAdjustment[] {
  return adjustments.flatMap((adjustment) =>
    (adjustment.calculation === 'FIXED' || adjustment.calculation === 'PERCENT')
      && typeof adjustment.value === 'number'
      ? [{ calculation: adjustment.calculation, value: adjustment.value }]
      : [],
  )
}

function groupByInvoiceNumber<TRow extends { invoice_number?: unknown }>(
  rows: readonly TRow[],
): Map<string, TRow[]> {
  const grouped = new Map<string, TRow[]>()
  for (const row of rows) {
    const invoiceNumber = asString(row.invoice_number)
    const existing = grouped.get(invoiceNumber)
    if (existing === undefined) grouped.set(invoiceNumber, [row])
    else existing.push(row)
  }
  return grouped
}

function groupPayments(paymentRows: Array<Partial<PaymentsDbRow>>): {
  paymentsByInvoice: Map<string, Array<Partial<PaymentsDbRow>>>
  paidAmountsByInvoice: Map<string, number>
} {
  const paymentsByInvoice = new Map<string, Array<Partial<PaymentsDbRow>>>()
  const paidAmountsByInvoice = new Map<string, number>()
  for (const payment of paymentRows) {
    if (payment.deleted_at != null && payment.deleted_at !== '') continue
    const invoiceNumber = asString(payment.invoice_number)
    const existing = paymentsByInvoice.get(invoiceNumber)
    if (existing === undefined) paymentsByInvoice.set(invoiceNumber, [payment])
    else existing.push(payment)
    if (payment.status === 'VERIFIED') {
      paidAmountsByInvoice.set(
        invoiceNumber,
        (paidAmountsByInvoice.get(invoiceNumber) ?? 0) + asNumber(payment.amount),
      )
    }
  }
  return { paymentsByInvoice, paidAmountsByInvoice }
}

function deriveInvoiceStatus(
  sourceStatus: unknown,
  grandTotal: number,
  paidAmount: number,
  dueDate: string,
  today: string,
): InvoiceDetailResponse['status'] {
  const status = trimmedCellText(sourceStatus).toUpperCase()
  if (status === 'DRAFT' || status === 'CANCELLED' || status === 'VOID') return status
  if (paidAmount >= grandTotal) return 'PAID'
  if (dueDate < today) return 'OVERDUE'
  if (paidAmount > 0) return 'PARTIALLY_PAID'
  return 'UNPAID'
}

function assembleInvoiceRows(
  invoiceRows: Array<Partial<InvoicesDbRow>>,
  itemRows: Array<Partial<InvoiceItemsDbRow>>,
  paymentRows: Array<Partial<PaymentsDbRow>>,
  today: string,
): InvoiceDetailResponse[] {
  const itemsByInvoice = groupByInvoiceNumber(itemRows)
  const { paymentsByInvoice, paidAmountsByInvoice } = groupPayments(paymentRows)

  return invoiceRows.map((invoice) => {
    const invoiceNumber = asString(invoice.invoice_number)
    const adjustments = parseJsonArray(invoice.adjustments).map(mapAdjustment)
    const items = [...(itemsByInvoice.get(invoiceNumber) ?? [])]
      .sort((left, right) => asNumber(left.item_no) - asNumber(right.item_no))
      .map((item) => {
        const itemAdjustments = parseJsonArray(item.adjustments).map(mapAdjustment)
        const calculated = computeInvoiceLine({
          quantity: asNumber(item.quantity),
          unitPrice: asNumber(item.unit_price),
          adjustments: calculatorAdjustments(itemAdjustments),
        })
        return {
          sourceItemId: asNullableString(item.source_item_id),
          sku: asNullableString(item.sku),
          description: asNullableString(item.description),
          unit: asNullableString(item.unit),
          quantity: typeof item.quantity === 'number' ? item.quantity : null,
          unitPrice: typeof item.unit_price === 'number' ? item.unit_price : null,
          subtotal: calculated.subtotal,
          adjustments: itemAdjustments,
          netTotal: calculated.netTotal,
        }
      })
    const activePayments = [...(paymentsByInvoice.get(invoiceNumber) ?? [])]
      .sort((left, right) => asString(left.created_at).localeCompare(asString(right.created_at)))
    const payments = activePayments.map((payment) => ({
      paymentId: asNullableString(payment.payment_id),
      amount: typeof payment.amount === 'number' ? payment.amount : null,
      method: payment.method ?? null,
      status: payment.status as InvoiceDetailResponse['payments'][number]['status'],
      paidAt: asNullableDateTime(payment.paid_at),
      reference: asNullableString(payment.reference),
      proofUrl: asNullableString(payment.proof_url),
      notes: asNullableString(payment.notes),
    }))
    const subtotal = roundMoney(items.reduce((sum, item) => sum + asNumber(item.netTotal), 0))
    const grandTotal = computeInvoiceTotal(
      items.map((item) => asNumber(item.netTotal)),
      calculatorAdjustments(adjustments),
    )
    const paidAmount = roundMoney(paidAmountsByInvoice.get(invoiceNumber) ?? 0)
    const customer = parseJsonRecord(invoice.customer)
    const dueDate = asDate(invoice.due_date)

    return {
      invoiceNumber,
      status: deriveInvoiceStatus(invoice.status, grandTotal, paidAmount, dueDate, today),
      billingType: invoice.billing_type as InvoiceDetailResponse['billingType'],
      billingPeriodStart: asNullableDate(invoice.billing_period_start),
      billingPeriodEnd: asNullableDate(invoice.billing_period_end),
      issuedDate: asDate(invoice.issued_date),
      dueDate,
      customerId: asString(invoice.customer_id),
      customer: {
        customerCode: asNullableString(customer.customer_code ?? customer.customerCode),
        customerName: asNullableString(customer.customer_name ?? customer.customerName),
        phone: asNullableString(customer.phone),
        address: asNullableString(customer.address),
      },
      items,
      adjustments,
      payments,
      subtotal,
      adjustmentTotal: roundMoney(grandTotal - subtotal),
      grandTotal,
      paidAmount,
      balanceDue: roundMoney(grandTotal - paidAmount),
    }
  })
}

function compareInvoiceRows(
  left: InvoiceDetailResponse,
  right: InvoiceDetailResponse,
  query: InvoiceListQuery,
): number {
  const leftValue = left[query.sortBy]
  const rightValue = right[query.sortBy]
  const comparison = typeof leftValue === 'number' && typeof rightValue === 'number'
    ? leftValue - rightValue
    : String(leftValue).localeCompare(String(rightValue))
  return query.sortOrder === 'asc' ? comparison : -comparison
}

export interface InvoiceServiceOptions {
  invoiceRepository?: () => InvoiceHeaderPort
  invoiceItemRepository?: () => InvoiceItemWriter
  invoiceItemReader?: () => InvoiceItemReader
  paymentRepository?: () => PaymentReader
  orderFormRepository?: () => OrderFormWriter
  orderItemRepository?: () => OrderItemReader
  invoiceViewRepository?: InvoiceViewReader
  syncInvoiceView?: ViewSyncFn
  generateItemId?: () => string
  generateDraftDigits?: () => number
  now?: () => Date
}

class DraftItemsWriteError extends ApiError {
  constructor(message: string, details: unknown) {
    super('INTERNAL_ERROR', message, details)
  }

  override get status() { return 502 }
}

/**
 * Owns the whole multi-sheet Invoice create workflow plus Invoice list/detail
 * reads. Validates the public request once
 * at the boundary, computes every line's `subtotal`/`net_total` server-side
 * (authoritative — the client's own live preview is never trusted), writes
 * the `InvoiceItem` batch FIRST (exactly ONE `batchAppend()`), then the
 * `Invoice` header row, then marks the source `OrderForm` row as invoiced,
 * syncs the materialized `InvoicesView` as the final external write, and
 * returns one of six distinct outcomes. Never throws for an expected outcome
 * (bad input, a rejected item batch, a failed header write, a failed
 * order-link write, or a failed view sync) — those are all represented in the
 * return value per `contracts/invoices/invoice-api.schema.ts`. Only a genuine
 * programmer error is expected to escape as a thrown error.
 */
export class InvoiceService {
  private readonly invoiceRepository: () => InvoiceHeaderPort
  private readonly invoiceItemRepository: () => InvoiceItemWriter
  private readonly invoiceItemReader: () => InvoiceItemReader
  private readonly paymentRepository: () => PaymentReader
  private readonly orderFormRepository: () => OrderFormWriter
  private readonly orderItemRepository: () => OrderItemReader
  private readonly syncInvoiceView: ViewSyncFn
  private readonly generateItemId: () => string
  private readonly generateDraftDigits: () => number
  private readonly now: () => Date

  constructor(options: InvoiceServiceOptions = {}) {
    this.invoiceRepository = options.invoiceRepository ?? getInvoicesRepository

    this.invoiceItemRepository = options.invoiceItemRepository ?? getInvoiceItemsRepository

    this.invoiceItemReader = options.invoiceItemReader ?? getInvoiceItemsRepository

    this.paymentRepository = options.paymentRepository ?? getPaymentsRepository

    this.orderFormRepository = options.orderFormRepository ?? getOrderFormRepository
    this.orderItemRepository = options.orderItemRepository ?? getOrderItemFormsRepository

    this.syncInvoiceView = options.syncInvoiceView ?? defaultSyncInvoiceView
    this.generateItemId = options.generateItemId ?? defaultGenerateItemId
    this.generateDraftDigits = options.generateDraftDigits ?? (() => randomInt(100_000_000))
    this.now = options.now ?? (() => new Date())
  }

  private async invoiceNumberAlreadyUsed(invoiceNumber: string): Promise<boolean> {
    try {
      // Compare exact keys here rather than using a GViz equality filter;
      // that builder strips apostrophes from filter values.
      const rows = await this.invoiceRepository().read({ select: ['invoice_number'] })
      return rows.some((row) => row.invoice_number === invoiceNumber)
    } catch {
      // The preflight is advisory; header append retains duplicate validation
      // so a failed read must never block invoice creation.
      return false
    }
  }

  async create(payload: unknown, staffId: string): Promise<CreateInvoiceResponse> {
    const parsed = invoiceCreateSchema.safeParse(payload)
    if (!parsed.success) {
      return {
        kind: 'validation_error',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.') || '(root)',
          message: issue.message,
        })),
      }
    }

    const request = parsed.data

    const issues = await this.validateSourceItems(request)
    if (issues.length > 0) return { kind: 'validation_error', issues }

    if (await this.invoiceNumberAlreadyUsed(request.invoiceNumber)) {
      return {
        kind: 'validation_error',
        issues: [{ path: 'invoiceNumber', message: 'invoice number is already in use' }],
      }
    }

    const { itemCommands, totals } = this.buildItems(request.invoiceNumber, request)

    // ── Items first, as ONE batch — never a loop. This ordering decides what
    //    a failure leaves behind: orphan item rows nothing references, never
    //    an issued invoice with no lines. Because the header is always status
    //    ISSUED, header-first failure would leave a staff-visible billable
    //    invoice with no lines. ──
    try {
      await this.invoiceItemRepository().batchAppend(itemCommands)
    } catch (error) {
      const failure = classifySheetWriteFailure(error)
      console.error('items_write_failed', error instanceof Error ? error.stack ?? error.message : String(error))
      return { kind: 'items_write_failed', message: failure.message, certainty: failure.certainty }
    }

    try {
      await this.invoiceRepository().append({
        ...this.buildHeader(request),
        invoice_number: request.invoiceNumber,
        status: 'ISSUED',
        created_by: staffId,
      })
    } catch (error) {
      // ⚠ Worst-case outcome: the item batch above already succeeded, so
      // itemCommands.length rows now exist referencing an invoice_number
      // with no header row. Reported as its own distinct kind — never
      // collapsed into items_write_failed — because a person now has to
      // reconcile this by hand, and a plain retry would append a second set
      // of items, regardless of `certainty`. This outcome carries no
      // `message` field in the public contract — only `certainty`.
      const failure = classifySheetWriteFailure(error)
      console.error('invoice_write_failed', error instanceof Error ? error.stack ?? error.message : String(error))
      return {
        kind: 'invoice_write_failed',
        invoiceNumber: request.invoiceNumber,
        itemCount: itemCommands.length,
        certainty: failure.certainty,
      }
    }

    if (request.sourceOrderId) {
      const failure = await this.linkOrder(request.invoiceNumber, request.sourceOrderId, staffId)
      if (failure) return failure
    }

    const viewSync = await this.refreshInvoiceView(request.invoiceNumber)
    if (viewSync.outcome !== 'confirmed') {
      return {
        kind: 'invoice_view_sync_failed',
        invoiceNumber: request.invoiceNumber,
        message: viewSync.message,
        certainty: viewSync.certainty,
      }
    }

    return {
      kind: 'created',
      invoiceNumber: request.invoiceNumber,
      ...totals,
    }
  }

  private async validateSourceItems(request: InvoiceDraftWriteRequest) {
    if (!request.items.some((item) => item.sourceItemId !== undefined)) return []
    const orderItems = request.sourceOrderId
      ? await this.orderItemRepository().read({
          select: ['id', 'order_id'],
          where: { order_id: request.sourceOrderId },
        })
      : []
    const orderItemIds = new Set(orderItems
      .filter((item) => item.order_id === request.sourceOrderId)
      .map((item) => item.id))
    return request.items.flatMap((item, index) =>
      item.sourceItemId !== undefined && !orderItemIds.has(item.sourceItemId)
        ? [{
            path: `items.${index}.sourceItemId`,
            message: request.sourceOrderId
              ? 'source item must belong to the source order'
              : 'source item requires a source order',
          }]
        : [],
    )
  }

  private buildItems(invoiceNumber: string, request: InvoiceDraftWriteRequest) {
    const lineCalculations = request.items.map((item) =>
      computeInvoiceLine({
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        adjustments: item.adjustments,
      }),
    )

    const itemCommands: Array<Partial<InvoiceItemsDbRow>> = request.items.map((item, index) => ({
      invoice_number: invoiceNumber,
      invoice_item_id: this.generateItemId(),
      item_no: index + 1, // 1-based, derived from array position — never client-sent
      // Package purchases have no source order. Order invoices fan out the
      // single sourceOrderId onto every line.
      source_order_id: request.sourceOrderId ?? null,
      source_item_id: item.sourceItemId ?? null,
      sku: item.sku ?? null,
      service_type: null,
      description: item.description,
      quantity: item.quantity,
      unit: item.unit ?? null,
      unit_price: item.unitPrice,
      subtotal: lineCalculations[index].subtotal,
      // InvoiceItems.adjustments is a text cell; serialize it before the row
      // reaches the sheet repository.
      adjustments: JSON.stringify(item.adjustments.map(toDbAdjustment)),
      net_total: lineCalculations[index].netTotal,
    }))

    // Line netTotals are already rounded money, but summing several 2-decimal
    // floats can itself reintroduce binary drift — round the sum once, same
    // as computeInvoiceTotal does for its linesTotal.
    const itemsTotal = roundMoney(
      lineCalculations.reduce((sum, calculation) => sum + calculation.netTotal, 0),
    )
    const invoiceTotal = computeInvoiceTotal(
      lineCalculations.map((calculation) => calculation.netTotal),
      request.adjustments,
    )

    return { itemCommands, totals: { itemCount: itemCommands.length, itemsTotal, invoiceTotal } }
  }

  private buildHeader(request: InvoiceDraftWriteRequest): Partial<InvoicesDbRow> {
    const customerSnapshot = {
      customer_code: request.customer.customerCode,
      customer_name: request.customer.customerName,
      ...(request.customer.phone !== undefined ? { phone: request.customer.phone } : {}),
      ...(request.customer.address !== undefined ? { address: request.customer.address } : {}),
    }
    return {
      billing_type: request.billingType ?? 'ORDER',
      issued_date: request.issuedDate,
      due_date: request.dueDate,
      ...(request.billingType === 'CYCLE'
        ? { billing_period_start: request.billingPeriodStart, billing_period_end: request.billingPeriodEnd }
        : {}),
      // Denormalized so GViz can filter without reaching into the JSON
      // snapshot — must equal customer.customer_code exactly.
      customer_id: request.customer.customerCode,
      // Invoices.customer and Invoices.adjustments are text cells; serialize
      // them before the row reaches the sheet repository.
      customer: JSON.stringify(customerSnapshot),
      adjustments: JSON.stringify(request.adjustments.map(toDbAdjustment)),
    }
  }

  private async linkOrder(invoiceNumber: string, sourceOrderId: string, staffId: string) {
    try {
      await this.orderFormRepository().update(sourceOrderId, { invoice_id: invoiceNumber, updated_by: staffId })
      return null
    } catch (error) {
      const failure = classifySheetWriteFailure(error)
      console.error('order_link_failed', error instanceof Error ? error.stack ?? error.message : String(error))
      return { kind: 'order_link_failed' as const, invoiceNumber, sourceOrderId, certainty: failure.certainty }
    }
  }

  private async refreshInvoiceView(invoiceNumber: string): Promise<InvoiceViewSyncResult> {
    try {
      return await this.syncInvoiceView(invoiceNumber)
    } catch (error) {
      return {
        outcome: 'failed',
        certainty: 'unknown',
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async createDraft(payload: unknown, staffId: string): Promise<InvoiceDraftWriteResponse> {
    const request = await this.parseDraftRequest(payload)
    const prefix = 'INV' + bangkokToday(this.now()).slice(2, 7).replace('-', '')
    const items = request.sourceOrderId ? await this.invoiceItemRepository().readFresh() : []
    for (let attempt = 0; attempt <= 5; attempt += 1) {
      const invoiceNumber = prefix + String(this.generateDraftDigits()).padStart(8, '0')
      const headers = await this.invoiceRepository().readFresh()
      if (request.sourceOrderId) this.requireUnbilledOrder(headers, items, request.sourceOrderId)
      if (headers.some((row) => trimmedCellText(row.invoice_number) === invoiceNumber)) continue

      const totals = await this.writeDraftItems(invoiceNumber, request)
      await this.invoiceRepository().append({
        ...this.buildHeader(request),
        invoice_number: invoiceNumber,
        status: 'DRAFT',
        created_by: staffId,
      })
      return { invoiceNumber, status: 'DRAFT', ...totals }
    }
    throw ApiError.conflict('Unable to allocate an unused invoice number')
  }

  async updateDraft(invoiceNumber: string, payload: unknown, staffId: string): Promise<InvoiceDraftWriteResponse> {
    const request = await this.parseDraftRequest(payload)
    invoiceNumber = invoiceNumber.trim()
    const headers = await this.invoiceRepository().readFresh()
    this.requireDraftTarget(headers, invoiceNumber)
    if (request.sourceOrderId) {
      const items = await this.invoiceItemRepository().readFresh()
      this.requireUnbilledOrder(headers, items, request.sourceOrderId, invoiceNumber)
    }
    const totals = await this.writeDraftItems(invoiceNumber, request, true)
    await this.invoiceRepository().update(invoiceNumber, {
      billing_period_start: null,
      billing_period_end: null,
      ...this.buildHeader(request),
      updated_by: staffId,
    })
    return { invoiceNumber, status: 'DRAFT', ...totals }
  }

  async deleteDraft(invoiceNumber: string, staffId: string): Promise<InvoiceDraftDeleteResponse> {
    invoiceNumber = invoiceNumber.trim()
    const headers = await this.invoiceRepository().readFresh()
    this.requireDraftTarget(headers, invoiceNumber)
    await this.invoiceRepository().update(invoiceNumber, {
      deleted_at: formatBangkokTimestamp(this.now()),
      deleted_by: staffId,
    })
    return { invoiceNumber, deleted: true }
  }

  async approveDraft(invoiceNumber: string, staffId: string): Promise<InvoiceDraftApproveResponse> {
    invoiceNumber = invoiceNumber.trim()
    const headers = await this.invoiceRepository().readFresh()
    const status = this.requireDraftTarget(headers, invoiceNumber, true)
    const items = await this.invoiceItemRepository().readFresh()
    const orderIds = new Set(items
      .filter((item) => trimmedCellText(item.invoice_number) === invoiceNumber)
      .map((item) => trimmedCellText(item.source_order_id))
      .filter(Boolean))
    if (orderIds.size > 1) throw ApiError.conflict(`Invoice '${invoiceNumber}' has multiple source orders`)
    const [sourceOrderId] = orderIds
    if (sourceOrderId) this.requireUnbilledOrder(headers, items, sourceOrderId, invoiceNumber, true)

    if (status === 'DRAFT') {
      await this.invoiceRepository().update(invoiceNumber, {
        status: 'ISSUED',
        issued_date: bangkokToday(this.now()),
        updated_by: staffId,
      })
    }

    const linkFailure = sourceOrderId ? await this.linkOrder(invoiceNumber, sourceOrderId, staffId) : null
    const orderLinked = Boolean(sourceOrderId) && !linkFailure
    const viewSynced = !linkFailure && (await this.refreshInvoiceView(invoiceNumber)).outcome === 'confirmed'
    return { invoiceNumber, status: 'ISSUED', viewSynced, orderLinked }
  }

  private async parseDraftRequest(payload: unknown): Promise<InvoiceDraftWriteRequest> {
    const request = parseOrThrow(invoiceDraftWriteSchema, payload)
    const issues = await this.validateSourceItems(request)
    if (issues.length > 0) throw ApiError.validation('Invalid request payload', { issues })
    return request
  }

  private requireDraftTarget(headers: Array<Partial<InvoicesDbRow>>, invoiceNumber: string, allowIssued = false) {
    const matches = headers.filter((row) =>
      invoiceNumber && trimmedCellText(row.invoice_number) === invoiceNumber && !trimmedCellText(row.deleted_at),
    )
    if (matches.length > 1) throw ApiError.conflict(`Invoice '${invoiceNumber}' resolved to multiple rows`)
    const invoice = matches[0]
    if (!invoice) throw ApiError.notFound(`Invoice '${invoiceNumber}' not found`)
    const status = trimmedCellText(invoice.status).toUpperCase()
    if (status !== 'DRAFT' && !(allowIssued && status === 'ISSUED')) {
      throw ApiError.conflict(`Invoice '${invoiceNumber}' is not a live draft`)
    }
    return status
  }

  private requireUnbilledOrder(
    headers: Array<Partial<InvoicesDbRow>>,
    items: Array<Partial<InvoiceItemsDbRow>>,
    orderId: string,
    excludedInvoiceNumber?: string,
    issuedOnly = false,
  ): void {
    const numbers = new Set(items
      .filter((item) => trimmedCellText(item.source_order_id) === orderId)
      .map((item) => trimmedCellText(item.invoice_number))
      .filter(Boolean))
    const conflict = headers.some((row) => {
      const number = trimmedCellText(row.invoice_number)
      const status = trimmedCellText(row.status).toUpperCase()
      return number !== excludedInvoiceNumber && numbers.has(number) && !trimmedCellText(row.deleted_at)
        && (status === 'ISSUED' || (!issuedOnly && status === 'DRAFT'))
    })
    if (conflict) throw ApiError.conflict(`Order '${orderId}' already has an invoice`)
  }

  private async writeDraftItems(invoiceNumber: string, request: InvoiceDraftWriteRequest, replace = false) {
    const { itemCommands, totals } = this.buildItems(invoiceNumber, request)
    const repository = this.invoiceItemRepository()
    if (replace) await repository.deleteByInvoiceNumber(invoiceNumber)
    try {
      await repository.batchAppend(itemCommands)
    } catch (error) {
      const failure = classifySheetWriteFailure(error)
      throw new DraftItemsWriteError(failure.message, { stage: 'items_write_failed', certainty: failure.certainty })
    }
    return totals
  }

  async update(invoiceNumber: string, payload: unknown, staffId: string): Promise<UpdateInvoiceResponse> {
    const request = parseOrThrow(invoiceStatusUpdateSchema, payload)
    if (invoiceNumber.trim() === '') {
      throw ApiError.notFound('Invoice number is required')
    }

    const rows = await this.invoiceRepository().read({ select: ['invoice_number', 'status', 'deleted_at'] })
    const invoice = rows.find((row) => row.invoice_number === invoiceNumber && !trimmedCellText(row.deleted_at))
    if (invoice === undefined) {
      throw ApiError.notFound(`Invoice '${invoiceNumber}' not found`)
    }
    if (trimmedCellText(invoice.status).toUpperCase() === 'DRAFT') {
      throw ApiError.conflict(`Invoice '${invoiceNumber}' is a draft. Use /invoice-drafts to change it.`)
    }

    if (invoice.status !== request.status) {
      if (invoice.status !== 'ISSUED') {
        throw ApiError.conflict(`Invoice '${invoiceNumber}' cannot transition from ${invoice.status}`)
      }

      try {
        await this.invoiceRepository().update(invoiceNumber, {
          status: request.status,
          updated_by: staffId,
        })
      } catch (error) {
        const failure = classifySheetWriteFailure(error)
        throw ApiError.internal(failure.message, {
          stage: 'invoice_status_write',
          certainty: failure.certainty,
        })
      }
    }

    try {
      const viewSync = await this.syncInvoiceView(invoiceNumber)
      return {
        invoiceNumber,
        status: request.status,
        viewSynced: viewSync.outcome === 'confirmed',
      }
    } catch {
      return { invoiceNumber, status: request.status, viewSynced: false }
    }
  }

  async list(query: ApiQueryParams): Promise<InvoiceListResult> {
    const validQuery = parseOrThrow(invoiceApiContract.query.list, query)
    const rows = await this.readInvoices(validQuery.orderId)
    const filtered = rows.filter((row) => this.matchesListQuery(row, validQuery))
    filtered.sort((left, right) => compareInvoiceRows(left, right, validQuery))

    const { items, pagination } = paginateInvoiceRows(filtered, validQuery.page, validQuery.perPage)
    return { items: items.map((row) => this.projectListRow(row)), pagination }
  }

  async listItems(query: ApiQueryParams): Promise<InvoiceListResult<InvoiceItemListResponse>> {
    const { customerId, orderId, sku, keyword, invoiceItemIds, page, perPage } =
      parseOrThrow(invoiceItemListQuerySchema, query)
    const ids = invoiceItemIds === undefined ? undefined : new Set(invoiceItemIds.split(','))
    const search = keyword?.toLowerCase()
    const [invoices, items] = await this.readInvoiceSources()
    const invoicesByNumber = new Map(invoices
      .filter((invoice) => !trimmedCellText(invoice.deleted_at)
        && trimmedCellText(invoice.status).toUpperCase() === 'ISSUED')
      .map((invoice) => [trimmedCellText(invoice.invoice_number), invoice]))
    const matches: Array<{ itemNo: number; row: InvoiceItemListResponse }> = []

    for (const item of items) {
      const invoiceNumber = trimmedCellText(item.invoice_number)
      const invoiceItemId = trimmedCellText(item.invoice_item_id)
      if (!invoiceNumber || !invoiceItemId) continue
      const invoice = invoicesByNumber.get(invoiceNumber)
      if (!invoice) continue
      const lineCustomerId = trimmedCellText(invoice.customer_id)
      const sourceOrderId = invoice.billing_type === 'CYCLE' ? null : trimmedCellText(item.source_order_id) || null
      const lineSku = trimmedCellText(item.sku) || null
      const description = trimmedCellText(item.description) || null
      if (customerId !== undefined && lineCustomerId !== customerId) continue
      if (orderId !== undefined && sourceOrderId !== orderId) continue
      if (sku !== undefined && lineSku !== sku) continue
      if (search && !description?.toLowerCase().includes(search)) continue
      if (ids && !ids.has(invoiceItemId)) continue

      matches.push({
        itemNo: asNumber(item.item_no),
        row: {
          invoiceItemId,
          invoiceNumber,
          issuedDate: asDate(invoice.issued_date),
          customerId: lineCustomerId,
          sourceOrderId,
          sourceItemId: trimmedCellText(item.source_item_id) || null,
          sku: lineSku,
          serviceType: trimmedCellText(item.service_type) || null,
          description,
          unit: trimmedCellText(item.unit) || null,
          quantity: typeof item.quantity === 'number' ? item.quantity : null,
          unitPrice: typeof item.unit_price === 'number' ? item.unit_price : null,
          subtotal: typeof item.subtotal === 'number' ? item.subtotal : null,
          netTotal: typeof item.net_total === 'number' ? item.net_total : null,
        },
      })
    }

    matches.sort((left, right) =>
      right.row.issuedDate.localeCompare(left.row.issuedDate)
      || right.row.invoiceNumber.localeCompare(left.row.invoiceNumber)
      || left.itemNo - right.itemNo,
    )
    const result = paginateInvoiceRows(matches, page, perPage)
    return {
      items: result.items.map(({ row }) => row),
      pagination: result.pagination,
    }
  }

  async getById(id: string): Promise<InvoiceDetailResponse> {
    const safeId = id.trim()
    if (safeId === '') throw ApiError.badRequest('id is required')

    const matches = (await this.readInvoices()).filter((row) => row.invoiceNumber === safeId)
    if (matches.length === 0) throw ApiError.notFound(`Resource '${safeId}' not found`)
    if (matches.length > 1) throw ApiError.conflict(`Resource '${safeId}' resolved to multiple rows`)
    return matches[0]
  }

  private readInvoiceSources() {
    return Promise.all([
      this.invoiceRepository().read(),
      this.invoiceItemReader().read(),
    ])
  }

  private async readInvoices(orderId?: string): Promise<InvoiceDetailResponse[]> {
    const [[invoices, items], payments] = await Promise.all([
      this.readInvoiceSources(),
      this.paymentRepository().read(),
    ])
    const matchingInvoiceNumbers = orderId === undefined ? null : new Set(items
      .filter((item) => item.source_order_id === orderId)
      .map((item) => item.invoice_number))
    const matchingInvoices = invoices.filter((invoice) =>
      !trimmedCellText(invoice.deleted_at)
      && (matchingInvoiceNumbers === null || matchingInvoiceNumbers.has(invoice.invoice_number)),
    )
    return assembleInvoiceRows(matchingInvoices, items, payments, bangkokToday(this.now()))
  }

  private matchesListQuery(row: InvoiceDetailResponse, query: InvoiceListQuery): boolean {
    if (query.keyword && !row.invoiceNumber.includes(query.keyword) && !row.customerId.includes(query.keyword)) return false
    if (query.customerId && row.customerId !== query.customerId) return false
    if (query.status && row.status !== query.status) return false
    if (query.dateFrom && row.issuedDate < query.dateFrom) return false
    if (query.dateTo && row.issuedDate > query.dateTo) return false
    return true
  }

  private projectListRow(row: InvoiceDetailResponse): InvoiceListResponse {
    const output: Record<string, unknown> = {}
    for (const field of Object.keys(invoiceApiContract.response.list.shape)) {
      output[field] = row[field as keyof InvoiceDetailResponse]
    }
    return output as InvoiceListResponse
  }
}
