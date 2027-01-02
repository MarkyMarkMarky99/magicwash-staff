import { ReadQueryDTO } from '../../shared/dtos/read-query.dto.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import type { z } from 'zod'
import type { RepositoryTransformer } from '../../shared/repositories/base.repository.js'
import { BaseCrudService } from '../../shared/services/base-crud.service.js'
import type { RowUpdate, TableRepository } from '../../shared/repositories/table-repository.js'
import {
  appointmentApiContract,
  appointmentWriteFailureCertaintySchema,
  reorderAppointmentsRequestSchema,
  type reorderAppointmentsResponseSchema,
  requestedDeliveryOrderIds,
} from '../../../contracts/appointments/appointment-api.schema.js'
import { appointmentsRowSchema } from '../../sheets/Appointments/Appointments.db-contract.js'
import { createAppointmentTransformer } from './appointment.transformer.js'
import type { WorkOrderService } from '../work-orders/work-order.service.js'
import { appointmentsFieldMap } from './appointment.mapping.js'
import {
  WriteCommittedUnreadableError,
  WriteRejectedError,
  WriteTransportError,
} from '../../shared/repositories/write-errors.js'
import { DuplicateRowKeyError } from '../../shared/repositories/sheet-row-lookup.js'
import { WriteRowIdentityMismatchError } from '../../shared/repositories/sheet-row-identity.js'
import { ApiError } from '../../shared/http/api-error.js'
import { normalizeSheetDate } from '../../../shared/utils/bangkok-datetime.js'
import { generateShortId } from '../../../shared/utils/id.js'

export type AppointmentSheetDbRow = z.infer<typeof appointmentsRowSchema>
export type AppointmentApiRow = z.infer<typeof appointmentApiContract.response.detail>
export type AppointmentSheetFieldMap = Partial<
  Record<keyof AppointmentSheetDbRow & string, string>
>
export type AppointmentListQuery = z.infer<typeof appointmentApiContract.query.list>
export type AppointmentCreateInput = z.infer<typeof appointmentApiContract.request.create>
export type AppointmentUpdateInput = z.infer<typeof appointmentApiContract.request.update>
export type AppointmentListResponse = z.infer<typeof appointmentApiContract.response.list>
export type AppointmentDetailResponse = z.infer<typeof appointmentApiContract.response.detail>
export type AppointmentCreateResponse = z.infer<typeof appointmentApiContract.response.create>
export type AppointmentUpdateResponse = z.infer<typeof appointmentApiContract.response.update>

type AppointmentReorderResponse = z.infer<typeof reorderAppointmentsResponseSchema>

type AppointmentWriteFailureCertainty = z.infer<typeof appointmentWriteFailureCertaintySchema>

interface AppointmentWriteFailure {
  certainty: AppointmentWriteFailureCertainty
  message: string
}

export type AppointmentCreateCommand = AppointmentCreateInput & {
  appointmentId: string
  status: 'CONFIRMED' | 'PENDING'
  serviceTier: 'STANDARD'
}

export type AppointmentSheetRepository = Pick<
  TableRepository<AppointmentSheetDbRow>, 'read' | 'readByKeys' | 'append' | 'update' | 'updateMany'
>

type DeliveryOrderReader = (id: string) => Promise<Pick<Awaited<ReturnType<WorkOrderService['getHeader']>>, 'customerId' | 'status'>>
type DeliveryOrderPort = Pick<WorkOrderService, 'update' | 'closeOpenTicketsForCompletedOrder'> & {
  getHeader: DeliveryOrderReader
}

export interface AppointmentServiceOptions {
  repository: AppointmentSheetRepository | (() => AppointmentSheetRepository)
  /** Optional DB column -> API field map for the sheet path. */
  fieldMap?: AppointmentSheetFieldMap
  /** Optional transformer for Address snapshot pack/unpack. */
  transformer?: RepositoryTransformer
  generateAppointmentId?: () => string
  workOrders?: DeliveryOrderPort
  deliveryOrderReader?: DeliveryOrderReader
  initialStatus?: AppointmentCreateCommand['status']
}

export class AppointmentService extends BaseCrudService<
  AppointmentApiRow,
  AppointmentListQuery,
  AppointmentCreateInput,
  AppointmentUpdateInput,
  AppointmentListResponse,
  AppointmentDetailResponse,
  AppointmentCreateResponse,
  AppointmentUpdateResponse,
  AppointmentSheetDbRow,
  AppointmentSheetFieldMap
> {
  private readonly appointmentRepository: () => AppointmentSheetRepository
  private readonly workOrders?: DeliveryOrderPort
  private readonly readDeliveryOrder?: DeliveryOrderReader
  private readonly generateAppointmentId: () => string
  private readonly initialStatus: AppointmentCreateCommand['status']

  constructor(input: AppointmentServiceOptions) {
    const repository = classifyAppointmentWrites(input.repository)
    super({
      repository,
      api: appointmentApiContract,
      searchFields: ['appointmentId', 'customerId', 'notes'],
      fieldMap: input.fieldMap ?? appointmentsFieldMap,
      transformer: input.transformer ?? createAppointmentTransformer(),
    })
    this.appointmentRepository = repository
    this.workOrders = input.workOrders
    this.readDeliveryOrder = input.deliveryOrderReader
    this.generateAppointmentId = input.generateAppointmentId ?? defaultAppointmentId
    this.initialStatus = input.initialStatus ?? 'CONFIRMED'
  }

  readForCustomer(customerId: string) {
    return this.appointmentRepository().read(new ReadQueryDTO<Partial<AppointmentSheetDbRow>>({
      where: { CustomerID: customerId },
    }))
  }

  override async update(id: string, payload: unknown): Promise<AppointmentUpdateResponse> {
    const request = parseOrThrow(appointmentApiContract.request.update, payload)
    const appointment = await super.update(id, request)
    if (request.status === 'COMPLETED' && isDelivery(appointment.appointmentType)) {
      const failedOrderIds: string[] = []
      for (const orderId of appointment.deliveryOrderIds) {
        try {
          await this.completeOrder(orderId, appointment.customerId, request.updatedBy)
        } catch (error) {
          failedOrderIds.push(orderId)
          console.error('Failed to complete delivery order', { orderId, error })
        }
      }
      if (failedOrderIds.length > 0) {
        throw ApiError.internal('Appointment completed, but linked order completion could not be confirmed', {
          appointmentId: appointment.appointmentId,
          ...(appointment.deliveryOrderId === null ? {} : { orderId: appointment.deliveryOrderId }),
          failedOrderIds,
        })
      }
    }
    return appointment
  }

  async reorder(payload: unknown): Promise<AppointmentReorderResponse> {
    const { appointmentDate, timeSlot, movedId, orderedIds, updatedBy } =
      parseOrThrow(reorderAppointmentsRequestSchema, payload)
    const repository = this.appointmentRepository()
    const found = await repository.readByKeys(orderedIds, [
      'AppointmentID', 'AppointmentDate', 'TimeSlot', 'Status', 'DeletedAt', 'RouteOrder',
    ])
    const rowsById = new Map<string, Partial<AppointmentSheetDbRow>>()
    for (const row of found) {
      const id = row.AppointmentID
      if (!id) continue
      if (rowsById.has(id)) throw ApiError.conflict(`Appointment '${id}' resolved to multiple rows. Refresh and try again.`)
      rowsById.set(id, row)
    }
    const rows = orderedIds.map((id) => {
      const row = rowsById.get(id)
      if (!row || row.DeletedAt) throw ApiError.notFound(`Appointment '${id}' not found`)
      return row
    })

    const updates: RowUpdate<AppointmentSheetDbRow>[] = []
    const items = rows.map((row, index) => {
      const appointmentId = orderedIds[index]!
      const isMoved = appointmentId === movedId
      const slotChanged = row.TimeSlot !== timeSlot
      if (normalizeSheetDate(row.AppointmentDate) !== appointmentDate || (!isMoved && slotChanged)) {
        throw ApiError.conflict('The appointment list has changed. Refresh and try again.')
      }
      if (isMoved && (row.Status === 'COMPLETED' || row.Status === 'CANCELLED' || row.Status === 'NO_SHOW')) {
        throw ApiError.badRequest('A finished appointment cannot be moved')
      }
      const routeOrder = index + 1
      if (row.RouteOrder !== routeOrder || slotChanged) {
        updates.push({
          keyValue: appointmentId,
          patch: {
            UpdatedBy: updatedBy,
            ...(row.RouteOrder !== routeOrder ? { RouteOrder: routeOrder } : {}),
            ...(slotChanged ? { TimeSlot: timeSlot } : {}),
          },
        })
      }
      return { appointmentId, timeSlot, routeOrder }
    })

    if (updates.length > 0) await repository.updateMany(updates)
    return { items }
  }

  protected override async prepareCreate(data: AppointmentCreateInput): Promise<AppointmentCreateCommand> {
    await this.validateLinks(requestedDeliveryOrderIds(data) ?? [], data.appointmentType, data.customerId)
    return {
      ...data,
      appointmentId: this.generateAppointmentId(),
      status: this.initialStatus,
      serviceTier: 'STANDARD',
      vehicle: data.vehicle ?? null,
    }
  }

  protected override async prepareUpdate(
    _id: string,
    data: AppointmentUpdateInput,
    existing: Partial<AppointmentApiRow>,
  ): Promise<AppointmentUpdateInput & { routeOrder?: '' }> {
    const ids = requestedDeliveryOrderIds(data)
    const appointmentType = data.appointmentType ?? existing.appointmentType
    if (ids !== undefined) {
      if (data.deliveryOrderIds === undefined && (existing.deliveryOrderIds?.length ?? 0) > 1) {
        throw ApiError.badRequest('Use deliveryOrderIds to replace multiple linked delivery orders')
      }
      await this.validateLinks(ids, appointmentType, existing.customerId)
    } else if (data.appointmentType === 'PICKUP' && existing.deliveryOrderIds?.length) {
      throw ApiError.badRequest('Only delivery appointments can link delivery orders')
    }
    const dateChanged = data.appointmentDate !== undefined
      && data.appointmentDate !== normalizeSheetDate(existing.appointmentDate)
    const slotChanged = data.timeSlot !== undefined && data.timeSlot !== existing.timeSlot
    return dateChanged || slotChanged ? { ...data, routeOrder: '' } : data
  }

  private async validateLinks(
    ids: string[],
    appointmentType: AppointmentApiRow['appointmentType'] | undefined,
    customerId: string | undefined,
  ): Promise<void> {
    if (ids.length === 0) return
    if (!isDelivery(appointmentType)) {
      throw ApiError.badRequest('Only delivery appointments can link delivery orders')
    }
    const read = this.readDeliveryOrder ?? ((id: string) => this.deliveryWorkOrders().then((service) => service.getHeader(id)))
    for (const id of ids) {
      const order = await this.readCustomerOrder(read, id, customerId)
      if (order.status === 'CANCELLED') {
        throw ApiError.badRequest(`Delivery order '${id}' is cancelled`)
      }
    }
  }

  private async completeOrder(orderId: string, customerId: string, updatedBy: string): Promise<void> {
    const workOrders = await this.deliveryWorkOrders()
    const order = await this.readCustomerOrder((id) => workOrders.getHeader(id), orderId, customerId)
    if (order.status === 'CANCELLED') return
    const { withStockTakeFreezeGuard } = await import('../../shared/services/stock-take-freeze.js')
    await withStockTakeFreezeGuard(async () => {
      if (order.status === 'COMPLETED') {
        await workOrders.closeOpenTicketsForCompletedOrder(orderId, updatedBy)
      } else {
        await workOrders.update(orderId, { status: 'COMPLETED', updatedBy })
      }
    })
  }

  private async readCustomerOrder(read: DeliveryOrderReader, id: string, customerId: string | undefined) {
    const order = await read(id).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 404) {
        throw ApiError.badRequest(`Delivery order '${id}' does not exist`)
      }
      throw error
    })
    const appointmentCustomerId = typeof customerId === 'string' ? customerId.trim() : ''
    if (!appointmentCustomerId || typeof order.customerId !== 'string' || order.customerId.trim() !== appointmentCustomerId) {
      throw ApiError.badRequest(`Delivery order '${id}' does not belong to the appointment customer`)
    }
    return order
  }

  private async deliveryWorkOrders(): Promise<DeliveryOrderPort> {
    return this.workOrders ?? (await import('../work-orders/work-order.module.js')).workOrderService
  }
}

function isDelivery(type: AppointmentApiRow['appointmentType'] | undefined): boolean {
  return type === 'DELIVERY' || type === 'PICKUP_DELIVERY'
}

/**
 * Translate only repository append/update failures into the existing API error
 * envelope. Reads and validation remain owned by BaseCrudService, so they do
 * not acquire write certainty accidentally.
 */
function classifyAppointmentWrites(
  provider: AppointmentSheetRepository | (() => AppointmentSheetRepository),
): () => AppointmentSheetRepository {
  const resolve = typeof provider === 'function' ? provider : () => provider

  return () => {
    const repository = resolve()

    return {
      read: (query) => repository.read(query),
      readByKeys: (keys, select) => repository.readByKeys(keys, select),
      append: (row) => runAppointmentWrite(() => repository.append(row)),
      update: (keyValue, patch) => runAppointmentWrite(() => repository.update(keyValue, patch)),
      updateMany: (updates) => runAppointmentWrite(() => repository.updateMany(updates)),
    }
  }
}

async function runAppointmentWrite<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write()
  } catch (error) {
    const failure = classifyWriteFailure(error)
    throw ApiError.internal(failure.message, { certainty: failure.certainty })
  }
}

/**
 * A definite Sheets API rejection is retry-safe. Every other failure is
 * deliberately treated as unknown: claiming rejection without proof could
 * cause a retry to create a duplicate appointment.
 */
function classifyWriteFailure(error: unknown): AppointmentWriteFailure {
  if (error instanceof WriteRejectedError || error instanceof DuplicateRowKeyError) {
    return {
      certainty: 'rejected',
      message: error.message,
    }
  }

  if (
    error instanceof WriteTransportError ||
    error instanceof WriteCommittedUnreadableError ||
    error instanceof WriteRowIdentityMismatchError
  ) {
    return {
      certainty: 'unknown',
      message: error.message,
    }
  }

  return {
    certainty: 'unknown',
    message: error instanceof Error ? error.message : String(error),
  }
}

function defaultAppointmentId(): string {
  return generateShortId('APPT-')
}
