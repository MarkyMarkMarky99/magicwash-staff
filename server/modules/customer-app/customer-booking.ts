import type { Pool } from 'pg'
import type { z } from 'zod'
import { customerAppointmentsApi } from '../../../contracts/customer-app/customer-app-api.schema.js'
import { normalizeSheetDate, normalizeSheetTimestamp } from '../../../shared/utils/bangkok-datetime.js'
import { ApiError } from '../../shared/http/api-error.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import { customerIdentities, CUSTOMER_REGISTRATION_ACTOR, type CustomerIdentity, type MagicCustomerIdentity } from '../../shared/repositories/customer-identity.repository.js'
import { getPostgresPool } from '../../shared/repositories/postgres/pool.js'
import { PostgresRepository } from '../../shared/repositories/postgres/postgres.repository.js'
import { inTransaction, lockTransaction } from '../../shared/repositories/postgres/transaction.js'
import { formatBangkokTimestamp } from '../../shared/utils/bangkok-timestamp.js'
import { appointmentsStore } from '../../sheets/Appointments/Appointments.repository.js'
import { appointmentsTableContract } from '../../sheets/Appointments/Appointments.table-contract.js'
import { createCustomersTransactionRepository, customersStore } from '../../sheets/Customers/Customers.repository.js'
import { AppointmentService, type AppointmentSheetDbRow } from '../appointments/appointment.service.js'
import { parseDeliveryOrderCell } from '../appointments/appointment.transformer.js'
import { customerNotices } from './customer-notices.js'

type Booking = z.infer<typeof customerAppointmentsApi.request.create>
const finished = new Set(['COMPLETED', 'CANCELLED', 'NO_SHOW'])
const activeToday = new Set(['CONFIRMED', 'IN_TRANSIT'])

function customerAppointment(row: Partial<AppointmentSheetDbRow>) {
  const deliveryOrderIds = parseDeliveryOrderCell(row.DeliveryOrderID)
  return {
    appointmentId: row.AppointmentID ?? '',
    customerId: row.CustomerID ?? '',
    appointmentType: row.AppointmentType ?? '',
    appointmentDate: normalizeSheetDate(row.AppointmentDate) ?? '',
    timeSlot: row.TimeSlot ?? '',
    status: row.Status ?? '',
    notes: row.Notes ?? null,
    pickupOrderId: row.PickupOrderID ?? null,
    deliveryOrderId: deliveryOrderIds.length === 1 ? deliveryOrderIds[0]! : null,
    deliveryOrderIds, deletedAt: null, createdAt: normalizeSheetTimestamp(row.CreatedAt) || null,
  }
}

async function liveAppointments(service: AppointmentService, customerId: string) {
  const appointments = await service.readForCustomer(customerId)
  return appointments.filter((row) => row.CustomerID === customerId && !row.DeletedAt).map(customerAppointment)
}

function validateBooking(booking: Booking, existing: ReturnType<typeof customerAppointment>[], now: Date) {
  const local = formatBangkokTimestamp(now)
  const today = local.slice(0, 10)
  const date = new Date(booking.appointmentDate + 'T00:00:00Z')
  const last = new Date(today + 'T00:00:00Z')
  last.setUTCDate(last.getUTCDate() + 14)
  if (booking.appointmentDate < today || date > last || date.getUTCDay() === 2
    || (booking.appointmentDate === today && booking.timeSlot.slice(0, 5) <= local.slice(11, 16))) {
    throw ApiError.badRequest('This appointment time is unavailable')
  }
  if (existing.some((row) => {
    const status = row.status.trim().toUpperCase()
    const type = row.appointmentType.trim().toUpperCase()
    const date = row.appointmentDate
    if (date && date !== today) return date > today && !finished.has(status)
    if (!activeToday.has(status) || type !== booking.appointmentType) return false
    return type === 'PICKUP' || row.deliveryOrderIds.includes(booking.orderId ?? '')
  })) throw ApiError.conflict('You already have an active appointment')
}

export class CustomerBooking {
  constructor(
    private readonly pool: () => Pool = getPostgresPool,
    private readonly identities = customerIdentities,
    private readonly notices = customerNotices,
    private readonly now = () => new Date(),
    private readonly orders: (id: string) => Promise<{ customerId: string; status: string | null }> = async (id) => {
      const { workOrderService } = await import('../work-orders/work-order.module.js')
      return workOrderService.getHeader(id)
    },
  ) {}

  async list(customerId: string) {
    this.requireStore()
    const service = new AppointmentService({
      repository: new PostgresRepository<AppointmentSheetDbRow>({ contract: appointmentsTableContract, pool: this.pool }),
    })
    return (await liveAppointments(service, customerId)).sort((a, b) => a.appointmentDate.localeCompare(b.appointmentDate)
      || a.timeSlot.localeCompare(b.timeSlot))
  }

  async create(identity: CustomerIdentity | MagicCustomerIdentity, payload: unknown) {
    const booking = parseOrThrow(customerAppointmentsApi.request.create, payload)
    this.requireStore()
    const customerId = identity.customerId
    if (!customerId) throw ApiError.forbidden()
    const order = booking.orderId ? await this.orders(booking.orderId) : undefined
    const { appointment, contact } = await inTransaction(this.pool(), async (client) => {
      await lockTransaction(client, 'customer-booking:' + customerId)
      if (order && order.customerId !== customerId) throw ApiError.notFound()
      const current = 'bindingVersion' in identity
        ? await this.identities.resolveMagicLink(identity.id, identity.bindingVersion, client)
        : await this.identities.resolve(identity.id, client)
      if (current?.customerId !== customerId) throw ApiError.unauthorized()
      const [profile] = await createCustomersTransactionRepository(client).readByKeys([customerId])
      if (!profile || profile.CustomerID !== customerId || profile.DeletedAt) throw ApiError.notFound()
      const now = this.now()
      const contact = {
        customerName: profile.CustomerName ?? '',
        customerIndex: profile.CustomerIndex ?? '',
        phone: profile.Phone ?? '',
        address: profile.Address ?? '',
      }
      const service = new AppointmentService({
        repository: new PostgresRepository<AppointmentSheetDbRow>({ contract: appointmentsTableContract, pool: this.pool, transaction: client, now: () => now }),
        deliveryOrderReader: async () => {
          if (!order) throw ApiError.notFound()
          return order
        },
      })
      validateBooking(booking, await liveAppointments(service, customerId), now)
      const saved = await service.create({
        ...booking,
        customerId, ...contact, customerCode: contact.customerIndex, location: profile.Location ?? '',
        deliveryOrderId: booking.orderId, createdBy: CUSTOMER_REGISTRATION_ACTOR,
      })
      return { appointment: { ...saved, createdAt: formatBangkokTimestamp(now), deletedAt: null }, contact }
    })
    await this.notices.booked(contact, appointment)
    return customerAppointmentsApi.response.create.parse(appointment)
  }

  private requireStore() {
    if (appointmentsStore() !== 'supabase' || customersStore() !== 'supabase') {
      throw ApiError.internal('Customer booking store is unavailable')
    }
  }
}

export const customerBooking = new CustomerBooking()
