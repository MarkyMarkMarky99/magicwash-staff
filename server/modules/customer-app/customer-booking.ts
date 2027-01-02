import type { Pool, PoolClient } from 'pg'
import type { z } from 'zod'
import { appointmentTimeSlotSchema } from '../../../contracts/appointments/appointment-api.schema.js'
import {
  customerAppointmentEditSchema, customerAppointmentsApi, customerEditableStatusSchema,
} from '../../../contracts/customer-app/customer-app-api.schema.js'
import { bangkokToday, normalizeSheetDate, normalizeSheetTimestamp } from '../../../shared/utils/bangkok-datetime.js'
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
import { customerReads, orderIsClosed } from './customer-read.service.js'

type BookingIdentity = CustomerIdentity | MagicCustomerIdentity
type AppointmentEdit = z.infer<typeof customerAppointmentEditSchema>
type Destination = z.infer<typeof customerAppointmentsApi.request.update>['destination']
type CustomerAppointment = ReturnType<typeof customerAppointment>
const active = new Set(['PENDING', 'CONFIRMED', 'IN_TRANSIT'])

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

function slotIsOpen({ appointmentDate, timeSlot }: Destination, type: string, now: Date, today: string) {
  const day = Date.parse(appointmentDate + 'T00:00:00+07:00')
  const firstDay = Date.parse(today + 'T00:00:00+07:00')
  if (day < firstDay || day > firstDay + 14 * 86_400_000
    || new Date(appointmentDate + 'T00:00:00Z').getUTCDay() === 2) return false
  const leadHours = type === 'PICKUP' ? 1 : 24
  const slotStart = Date.parse(appointmentDate + 'T' + timeSlot.slice(0, 5) + ':00+07:00')
  return slotStart - now.getTime() >= leadHours * 3_600_000
}

function hasConflictingAppointment(existing: CustomerAppointment[], today: string, type: string,
  deliveryOrderIds: readonly string[], excludeId?: string) {
  const includesPickup = type === 'PICKUP' || type === 'PICKUP_DELIVERY'
  const includesDelivery = type === 'DELIVERY' || type === 'PICKUP_DELIVERY'
  return existing.some(row => {
    if (row.appointmentId === excludeId || row.appointmentDate < today || !active.has(row.status.trim().toUpperCase())) return false
    const currentType = row.appointmentType.trim().toUpperCase()
    const conflictingPickup = includesPickup && (currentType === 'PICKUP' || currentType === 'PICKUP_DELIVERY')
    const conflictingDelivery = includesDelivery && (currentType === 'DELIVERY' || currentType === 'PICKUP_DELIVERY')
      && row.deliveryOrderIds.some(id => deliveryOrderIds.includes(id))
    return conflictingPickup || conflictingDelivery
  })
}

function validateDestination(slot: Destination, type: string, now: Date) {
  if (!slotIsOpen(slot, type, now, bangkokToday(now))) throw ApiError.badRequest('This appointment time is unavailable')
}

function openSlots(type: string, now: Date, today: string) {
  const start = Date.parse(today + 'T00:00:00Z')
  return Array.from({ length: 15 }, (_, day) => {
    const appointmentDate = new Date(start + day * 86_400_000).toISOString().slice(0, 10)
    const timeSlots = appointmentTimeSlotSchema.options.filter(timeSlot => slotIsOpen({ appointmentDate, timeSlot }, type, now, today))
    return { appointmentDate, timeSlots }
  }).filter(day => day.timeSlots.length)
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
    private readonly hasOpenOrder = (customerId: string) => customerReads.hasOpenOrder(customerId),
  ) {}

  async list(customerId: string) {
    this.requireStore()
    const service = new AppointmentService({
      repository: new PostgresRepository<AppointmentSheetDbRow>({ contract: appointmentsTableContract, pool: this.pool }),
    })
    return (await liveAppointments(service, customerId)).sort((a, b) => a.appointmentDate.localeCompare(b.appointmentDate)
      || a.timeSlot.localeCompare(b.timeSlot))
  }

  async cardOptions(customerId: string) {
    const existing = await this.list(customerId)
    const pickupBlockedByOpenOrder = await this.hasOpenOrder(customerId)
    const now = this.now()
    const today = bangkokToday(now)
    return {
      appointments: existing.flatMap((row) => {
        const status = customerEditableStatusSchema.safeParse(row.status)
        if (!status.success || row.appointmentDate <= today) return []
        return [{
          appointmentId: row.appointmentId, appointmentType: row.appointmentType,
          appointmentDate: row.appointmentDate, timeSlot: row.timeSlot, status: status.data,
          moveAvailability: hasConflictingAppointment(existing, today, row.appointmentType, row.deliveryOrderIds, row.appointmentId) ? []
            : openSlots(row.appointmentType, now, today),
        }]
      }),
      pickupBlockedByOpenOrder,
      pickupAvailability: pickupBlockedByOpenOrder || hasConflictingAppointment(existing, today, 'PICKUP', [])
        ? [] : openSlots('PICKUP', now, today),
    }
  }

  async create(identity: BookingIdentity, payload: unknown) {
    const booking = parseOrThrow(customerAppointmentsApi.request.create, payload)
    const order = booking.orderId ? await this.orders(booking.orderId) : undefined
    const { appointment, contact } = await this.withBookingLock(identity, async ({ client, customerId, now, contact, location }) => {
      if (order && order.customerId !== customerId) throw ApiError.notFound()
      validateDestination(booking, booking.appointmentType, now)
      if (order && orderIsClosed(order.status)) throw ApiError.conflict('This delivery order is closed')
      if (booking.appointmentType === 'PICKUP' && await this.hasOpenOrder(customerId)) {
        throw ApiError.conflict('Arrange delivery for your open order before requesting a pickup', { code: 'open_order' })
      }
      const service = new AppointmentService({
        repository: this.repository(client, now),
        initialStatus: 'PENDING',
        deliveryOrderReader: async () => {
          if (!order) throw ApiError.notFound()
          return order
        },
      })
      const existing = await liveAppointments(service, customerId)
      if (hasConflictingAppointment(existing, bangkokToday(now), booking.appointmentType, booking.orderId ? [booking.orderId] : [])) {
        throw ApiError.conflict('You already have an active appointment for this request')
      }
      const saved = await service.create({
        ...booking,
        customerId, ...contact, customerCode: contact.customerIndex, location,
        deliveryOrderId: booking.orderId, createdBy: CUSTOMER_REGISTRATION_ACTOR,
      })
      return { appointment: { ...saved, createdAt: formatBangkokTimestamp(now), deletedAt: null }, contact }
    })
    await this.notices.appointmentChanged('requested', contact, appointment)
    return customerAppointmentsApi.response.create.parse(appointment)
  }

  move(identity: BookingIdentity, payload: unknown) {
    const { destination, ...edit } = parseOrThrow(customerAppointmentsApi.request.update, payload)
    return this.edit(identity, edit, destination)
  }

  cancel(identity: BookingIdentity, payload: unknown) {
    return this.edit(identity, parseOrThrow(customerAppointmentEditSchema, payload))
  }

  private async edit(identity: BookingIdentity, { appointmentId, expected }: AppointmentEdit, destination?: Destination) {
    const status = destination ? 'PENDING' : 'CANCELLED'
    const { appointment, contact, changed } = await this.withBookingLock(identity, async ({ client, customerId, now, contact }) => {
      const locked = await client.query(`
        SELECT "AppointmentID" FROM app_data."Appointments"
        WHERE "AppointmentID" = $1 AND "CustomerID" = $2 FOR UPDATE
      `, [appointmentId, customerId])
      if (!locked.rows.length) throw ApiError.notFound()
      const repository = this.repository(client, now)
      const [row] = await repository.readByKeys([appointmentId])
      if (!row || row.CustomerID !== customerId || row.DeletedAt) throw ApiError.notFound()
      const current = customerAppointment(row)
      if (current.appointmentDate !== expected.appointmentDate || current.timeSlot !== expected.timeSlot
        || current.status !== expected.status) throw ApiError.conflict('This appointment changed. Refresh and try again.')
      if (current.appointmentDate <= bangkokToday(now)) throw ApiError.conflict('Contact the shop to change this appointment')
      if (destination) {
        validateDestination(destination, current.appointmentType, now)
        const existing = await liveAppointments(new AppointmentService({ repository }), customerId)
        if (hasConflictingAppointment(existing, bangkokToday(now), current.appointmentType, current.deliveryOrderIds, appointmentId)) {
          throw ApiError.conflict('You already have an active appointment for this request')
        }
        if (current.appointmentType !== 'PICKUP') {
          for (const id of current.deliveryOrderIds) {
            const order = await this.orders(id)
            if (order.customerId !== customerId) throw ApiError.notFound()
            if (orderIsClosed(order.status)) throw ApiError.conflict('This delivery order is closed')
          }
        }
        if (current.status === status && current.appointmentDate === destination.appointmentDate && current.timeSlot === destination.timeSlot) {
          return { appointment: current, contact, changed: false }
        }
      }
      const saved = await repository.update(appointmentId, {
        Status: status, UpdatedBy: CUSTOMER_REGISTRATION_ACTOR,
        ...(destination ? { AppointmentDate: destination.appointmentDate, TimeSlot: destination.timeSlot, RouteOrder: null } : {}),
      })
      return { appointment: customerAppointment(saved), contact, changed: true }
    })
    if (changed) await this.notices.appointmentChanged(destination ? 'moved' : 'cancelled', contact, appointment)
    return customerAppointmentsApi.response.update.parse(appointment)
  }

  private repository(transaction: PoolClient, now: Date) {
    return new PostgresRepository<AppointmentSheetDbRow>({
      contract: appointmentsTableContract, pool: this.pool, transaction, now: () => now,
    })
  }

  private withBookingLock<T>(identity: BookingIdentity, work: (context: {
    client: PoolClient
    customerId: string
    now: Date
    contact: { customerName: string; customerIndex: string; phone: string; address: string }
    location: string
  }) => Promise<T>) {
    this.requireStore()
    const customerId = identity.customerId
    if (!customerId) throw ApiError.forbidden()
    return inTransaction(this.pool(), async (client) => {
      await lockTransaction(client, 'customer-booking:' + customerId)
      await client.query('SELECT id FROM ops.customer_identities WHERE id = $1 FOR SHARE', [identity.id])
      const current = 'bindingVersion' in identity
        ? await this.identities.resolveMagicLink(identity.id, identity.bindingVersion, client)
        : await this.identities.resolve(identity.id, client)
      if (current?.customerId !== customerId) throw ApiError.unauthorized()
      const [profile] = await createCustomersTransactionRepository(client).readByKeys([customerId])
      if (!profile || profile.CustomerID !== customerId || profile.DeletedAt) throw ApiError.notFound()
      const contact = {
        customerName: profile.CustomerName ?? '',
        customerIndex: profile.CustomerIndex ?? '',
        phone: profile.Phone ?? '',
        address: profile.Address ?? '',
      }
      return work({ client, customerId, now: this.now(), contact, location: profile.Location ?? '' })
    })
  }

  private requireStore() {
    if (appointmentsStore() !== 'supabase' || customersStore() !== 'supabase') {
      throw ApiError.internal('Customer booking store is unavailable')
    }
  }
}

export const customerBooking = new CustomerBooking()
