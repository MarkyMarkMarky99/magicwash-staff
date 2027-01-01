import assert from 'node:assert/strict'
import { AppointmentService, type AppointmentSheetDbRow, type AppointmentSheetRepository } from '../../../../../server/modules/appointments/appointment.service.js'
import { WorkOrderService, type JobTicketCompletionRepository } from '../../../../../server/modules/work-orders/work-order.service.js'
import type { OrderFormDbRow } from '../../../../../server/modules/work-orders/work-order.mapping.js'
import { getStockTakesRepository } from '../../../../../server/sheets/StockTakes/StockTakes.repository.js'
import { stubClearStockTake } from '../../stock-take-freeze.fixture.js'
import { createAppointmentRoutes } from '../../../../../server/modules/appointments/appointment.routes.js'

function responseRow(appointmentId: string): AppointmentSheetDbRow {
  return {
    AppointmentID: appointmentId,
    CustomerID: 'CUST-1',
    AppointmentType: 'PICKUP',
    AppointmentDate: '2026-04-02',
    TimeSlot: '13:00-15:00',
    Status: 'CONFIRMED',
    Address: JSON.stringify({
      CustomerName: 'Somchai',
      CustomerLabel: 'WIX',
      Phone: '0812345678',
      Address: '12 ถนนสุขุมวิท',
      Location: 'Bangkok',
    }),
    PickupOrderID: null,
    DeliveryOrderID: null,
    Notes: null,
    CreatedAt: '2026-04-01 07:34:56',
    UpdatedAt: null,
    CreatedBy: null,
    UpdatedBy: null,
    ServiceTier: null,
    DeletedAt: null,
    DeletedBy: null,
    Vehicle: null,
    RouteOrder: null,
  }
}

let row = responseRow('APPT-existing')
let updateFails = false
const repository: AppointmentSheetRepository = {
  readRaw() { return assert.fail('Unexpected raw read') },
  queryBuilder() { return assert.fail('Unexpected query builder') },
  updateMany() { return assert.fail('Unexpected batch update') },
  async read() { return [row] },
  async append() { throw new Error('unexpected append') },
  async update(id, patch) { if (updateFails) throw new Error('update failed'); row = { ...row, ...patch }; return row },
}
const orders = new Map<string, Partial<OrderFormDbRow>>()
const orderWrites: string[] = []
const ticketReads: string[] = []
type TicketUpdate = Parameters<JobTicketCompletionRepository['updateMany']>[0][number]
const ticketWrites: TicketUpdate[] = []
const closedTickets = new Set<string>()
let failTicketsFor: string | undefined
const workOrders = new WorkOrderService({
  orderFormRepository: () => ({
    async read(query) {
      const order = orders.get(query?.id ?? '')
      return order ? [order] : []
    },
    async append() { assert.fail('Unexpected order append') },
    async update(id, patch) {
      orderWrites.push(id)
      const order = { ...orders.get(id), ...patch } as OrderFormDbRow
      orders.set(id, order)
      return order
    },
  }),
  jobTicketCompletionRepository: () => ({
    async read(query) {
      const id = query?.where?.order_id ?? ''
      ticketReads.push(id)
      const tickets: Awaited<ReturnType<JobTicketCompletionRepository['read']>> = [
        { id, status: 'Pending' },
        { id: id + '-started', status: 'In Progress', started_at: '2026-04-02 09:00:00', started_by: 'washer' },
        { id: id + '-closed', status: 'Completed' },
        { id: id + '-deleted', status: 'Pending', deleted_at: '2026-04-02 09:00:00' },
      ]
      return tickets.map(ticket => closedTickets.has(ticket.id!) ? { ...ticket, status: 'Completed' } : ticket)
    },
    async updateMany(updates) {
      if (updates[0]?.keyValue === failTicketsFor) throw new Error('ticket completion failed')
      ticketWrites.push(...updates)
      for (const update of updates) closedTickets.add(update.keyValue)
      return []
    },
  }),
  now: () => new Date('2026-04-02T03:30:00Z'),
})
const service = new AppointmentService({ repository, workOrders })
const routes = createAppointmentRoutes(service)
const id = 'APPT-existing'
const completed = { status: 'COMPLETED', updatedBy: 'driver' }
stubClearStockTake()

for (const type of ['PICKUP', 'DELIVERY', 'PICKUP_DELIVERY'] as const) {
  for (const deliveryId of [null, '', '   ', 'order-1']) {
    for (const status of ['CONFIRMED', 'COMPLETED'] as const) {
      row = { ...responseRow(id), AppointmentType: type, DeliveryOrderID: deliveryId }
      orders.set('order-1', { id: 'order-1', customer_id: 'CUST-1', status: 'APPROVED' })
      const count = orderWrites.length
      const result = await service.update(id, { status, updatedBy: 'driver' })
      assert.equal(result.status, status)
      const eligible = type !== 'PICKUP' && deliveryId === 'order-1' && status === 'COMPLETED'
      assert.equal(orderWrites.length, count + (eligible ? 1 : 0))
    }
  }
}

row = { ...responseRow(id), AppointmentType: 'DELIVERY', DeliveryOrderID: 'first,foreign,skip,later' }
for (const orderId of ['first', 'foreign', 'skip', 'later']) {
  orders.set(orderId, {
    id: orderId, customer_id: orderId === 'foreign' ? 'other' : 'CUST-1',
    status: orderId === 'skip' ? 'CANCELLED' : 'APPROVED',
  })
}
const originalError = console.error
const logs: unknown[][] = []
const route = (actor: 'AI' | 'AI-driver' | 'driver' = 'AI') => routes.item!.handleRequest({
  method: 'PATCH', params: { id }, query: {}, headers: {}, body: { status: 'COMPLETED', updatedBy: 'spoofed' },
  staff: { staffId: actor, role: 'delivery', email: 'staff@example.com', name: actor, departments: [] },
})
try {
  console.error = (...args) => logs.push(args)
  failTicketsFor = 'first'
  let before = orderWrites.length
  const aiResponse = await route()
  assert.equal(aiResponse.status, 500)
  assert.deepEqual((aiResponse.body as { error: { details: unknown } }).error.details, {
    appointmentId: id, failedOrderIds: ['first', 'foreign'],
  })
  assert.deepEqual(orderWrites.slice(before), ['first', 'later'])
  assert.equal(orders.get('later')?.status, 'COMPLETED')
  assert.equal(row.Status, 'COMPLETED')
  assert.equal(row.UpdatedBy, 'AI')
  assert.equal(logs.filter(([message]) => message === 'Failed to complete delivery order').length, 2)

  failTicketsFor = undefined
  row = { ...row, DeliveryOrderID: 'first,later' }
  const ticketCount = ticketWrites.length
  before = orderWrites.length
  const retry = await service.update(id, completed)
  assert.equal(retry.status, 'COMPLETED')
  assert.equal(orderWrites.length, before)
  assert.deepEqual(ticketWrites.slice(ticketCount), [
    { keyValue: 'first', patch: { status: 'Completed', completed_at: '2026-04-02 10:30:00',
      started_at: '2026-04-02 10:30:00', started_by: 'driver', scanned_by: 'driver', updated_by: 'driver' } },
    { keyValue: 'first-started', patch: { status: 'Completed', completed_at: '2026-04-02 10:30:00',
      scanned_by: 'driver', updated_by: 'driver' } },
  ])

  row = { ...row, DeliveryOrderID: 'first' }
  closedTickets.delete('first')
  failTicketsFor = 'first'
  const serviceAccountResponse = await route('AI-driver')
  assert.equal(serviceAccountResponse.status, 500)
  assert.deepEqual((serviceAccountResponse.body as { error: { details: unknown } }).error.details, {
    appointmentId: id, orderId: 'first', failedOrderIds: ['first'],
  })
  assert.equal(row.UpdatedBy, 'AI-driver')
  const plain = await route('driver')
  assert.equal(plain.status, 500)
  assert.equal(row.UpdatedBy, 'driver')
  assert.deepEqual((plain.body as { error: { details: unknown } }).error.details, {
    appointmentId: id, orderId: 'first', failedOrderIds: ['first'],
  })
  const writesBeforeRetry = orderWrites.length
  failTicketsFor = undefined
  const driverRetry = await route('driver')
  assert.equal(driverRetry.status, 200)
  assert.deepEqual((driverRetry.body as { data: { deliveryOrderIds: string[] } }).data.deliveryOrderIds, ['first'])
  assert.equal(orderWrites.length, writesBeforeRetry)
  assert.ok(closedTickets.has('first'))

  const beforeReads = ticketReads.length
  row = { ...row, DeliveryOrderID: 'first,later' }
  orders.get('later')!.status = 'APPROVED'
  getStockTakesRepository().readFresh = async () => [{ id: 'stock-take', status: 'OPEN' }]
  await assert.rejects(() => service.update(id, completed), {
    details: { appointmentId: id, failedOrderIds: ['first', 'later'] },
  })
  assert.equal(orderWrites.length, before)
  assert.equal(ticketReads.length, beforeReads)

  await service.update(id, { notes: 'Already complete', updatedBy: 'driver' })
  updateFails = true
  await assert.rejects(() => service.update(id, completed), /update failed/)
  await assert.rejects(() => service.update(id, { status: 'invalid', updatedBy: 'driver' }))
  assert.equal(ticketReads.length, beforeReads)
} finally {
  console.error = originalError
}
console.log('appointment completer dry test passed')
