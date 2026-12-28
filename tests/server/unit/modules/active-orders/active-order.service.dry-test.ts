import assert from 'node:assert/strict'
import { activeOrderRowSchema } from '../../../../../contracts/active-orders/active-order-api.schema.js'
import { createActiveOrderRoutes } from '../../../../../server/modules/active-orders/active-order.module.js'
import { ActiveOrderService, resolveActiveOrderStage } from '../../../../../server/modules/active-orders/active-order.service.js'
import { jobTicketsRowSchema } from '../../../../../server/sheets/JobTickets/JobTickets.db-contract.js'
import { orderFormRowSchema } from '../../../../../server/sheets/OrderForm/OrderForm.db-contract.js'
import { deriveGVizColumns, GVizQueryBuilder } from '../../../../../server/shared/repositories/utils/gviz-query.builder.js'

const washing = { department: 'Washing', status: 'Pending' }
const washDone = { ...washing, status: 'Completed' }
const dryCleaning = { department: 'DryCleaning', status: 'In Progress' }
const dryDone = { ...dryCleaning, status: 'Completed' }
const ironing = { department: 'Ironing', status: 'Pending' }
const ironDone = { ...ironing, status: 'Completed' }
const folding = { department: 'Folding', status: 'Pending' }
const foldDone = { ...folding, status: 'Completed' }
const packaging = { department: 'Packaging', status: 'Pending' }
const packDone = { ...packaging, status: 'Completed' }
const cancelled = { ...dryCleaning, status: 'Cancelled' }
const deleted = { ...washing, deleted_at: 'Date(2026,11,26)' }
const ignored = [{ department: 'Tagging', status: 'Pending' }, { department: 'Logistics', status: 'Pending' }]

const stages = [
  ['no tickets', [], 'NO_JOBS', 0, 0, false],
  ['cancelled only', [cancelled], 'NO_JOBS', 0, 0, false],
  ['ignored and deleted only', [...ignored, deleted], 'NO_JOBS', 0, 0, false],
  ['mixed services', [washDone, dryCleaning, ironing, packaging], 'WASHING', 1, 2, true],
  ['dry cleaning completed', [washing, dryDone, packDone], 'WASHING', 1, 2, false],
  ['blank status beside completed', [washDone, { ...washing, status: '' }, { ...washing, status: null }], 'WASHING', 1, 3, false],
  ['iron after both washing services finish', [washDone, dryDone, ironing, ironDone, packDone], 'IRONING', 1, 2, false],
  ['skip washing', [ironing, packaging], 'IRONING', 0, 1, false],
  ['iron before fold in a mixed order', [washDone, ironing, folding, packaging], 'IRONING', 0, 1, false],
  ['fold after washing', [washDone, folding, foldDone, packaging], 'FOLDING', 1, 2, false],
  ['pack after folding', [washDone, foldDone, packaging], 'PACKAGING', 0, 1, false],
  ['fold left open behind packaging', [washDone, folding, packDone], 'FOLDING', 0, 1, false],
  ['skip ironing and disregard cancelled and deleted', [washDone, cancelled, deleted, packaging, packDone], 'PACKAGING', 1, 2, false],
  ['skip washing and ironing', [packaging], 'PACKAGING', 0, 1, false],
  ['all jobs completed with ignored open jobs', [washDone, dryDone, ironDone, packDone, ...ignored], 'READY', 0, 0, false],
  ['only packaging completed', [packDone], 'READY', 0, 0, false],
] as const

for (const [label, tickets, stage, completedJobs, totalJobs, dryCleaning] of stages) {
  assert.deepEqual(resolveActiveOrderStage('APPROVED', tickets), { stage, completedJobs, totalJobs, dryCleaning }, label)
}
for (const status of ['PENDING', 'RECEIVED', 'SUBMITTED']) {
  assert.deepEqual(resolveActiveOrderStage(status, [dryCleaning]), {
    stage: 'BEFORE_APPROVE', completedJobs: 0, totalJobs: 0, dryCleaning: false,
  }, status)
}

const orderQueries: string[] = []
const ticketQueries: string[] = []
const orderReader = {
  queryBuilder: () => GVizQueryBuilder.fromColumns(deriveGVizColumns(orderFormRowSchema)),
  async readRaw(query: string) {
    orderQueries.push(query)
    return [
      { id: 'z-invalid', status: 'APPROVED', due_date: 'Date(2026,1,30)', quantity: Infinity },
      { id: 'zz-invalid-iso', status: 'APPROVED', due_date: '2026-02-30T10:00:00Z' },
      { id: 'z-later', status: 'SUBMITTED', due_date: 'Date(2026,11,28)', quantity: ' 3.5 ' },
      { id: 'b-tie', status: 'RECEIVED', due_date: '2026-12-26T17:04:00Z', quantity: 'invalid' },
      { id: ' 42 ', order_number: 123, customer_id: 456, service_type: ' WSIR ', status: 'APPROVED', due_date: 'Date(2026,11,27)', quantity: 0 },
      { id: 'a-null', order_number: ' ', customer_id: null, status: 'PENDING', due_date: '', quantity: ' ' },
      { id: ' ', status: 'APPROVED' },
      { id: 'completed', status: 'COMPLETED' },
      { id: 'cancelled', status: 'CANCELLED' },
    ]
  },
}

const ticketReader = {
  queryBuilder: () => GVizQueryBuilder.fromColumns(deriveGVizColumns(jobTicketsRowSchema)),
  async readRaw(query: string) {
    ticketQueries.push(query)
    return [
      { order_id: ' 42 ', ...washDone, deleted_at: '' },
      { order_id: 42, ...dryCleaning, status: null },
      { order_id: '42', ...packDone },
      { order_id: '42', ...cancelled },
      { order_id: '42', ...deleted },
      { order_id: 'other', ...washing },
      { order_id: ' ', ...washing },
    ]
  },
}

const service = new ActiveOrderService(() => orderReader, () => ticketReader)
const pending = service.get()
assert.deepEqual(orderQueries, ["select A, B, C, E, F, G, H where (G = 'PENDING' or G = 'RECEIVED' or G = 'SUBMITTED' or G = 'APPROVED')"])
assert.deepEqual(ticketQueries, ["select B, F, M, V\nwhere D = 'ITEM' and (F = 'Washing' or F = 'DryCleaning' or F = 'Ironing' or F = 'Folding' or F = 'Packaging')"])
const rows = await pending
assert.deepEqual(rows.map(row => [row.orderId, row.dueDate, row.quantity]), [
  ['42', '2026-12-27', 0],
  ['b-tie', '2026-12-27', null],
  ['z-later', '2026-12-28', 3.5],
  ['a-null', null, null],
  ['z-invalid', null, null],
  ['zz-invalid-iso', null, null],
])
assert.deepEqual(rows[0], {
  orderId: '42', orderNumber: '123', customerId: '456', dueDate: '2026-12-27',
  serviceType: 'WSIR', quantity: 0, stage: 'WASHING', completedJobs: 1, totalJobs: 2, dryCleaning: true,
})
assert.equal(rows[3]?.orderNumber, null)
assert.equal(rows[3]?.customerId, '')
assert.equal(rows[3]?.serviceType, null)
assert.deepEqual(activeOrderRowSchema.array().parse(rows), rows)

const routes = createActiveOrderRoutes(service)
assert.ok(routes.collection)
assert.equal(routes.item, undefined)
const request = { query: {}, body: undefined, headers: {}, params: {} }
const result = await routes.collection.handleRequest({ ...request, method: 'GET' })
assert.equal(result.status, 200)
assert.deepEqual((result.body as { data: unknown }).data, rows)
assert.equal(orderQueries.length, 2)
assert.equal(ticketQueries.length, 2)
const wrongMethod = await routes.collection.handleRequest({ ...request, method: 'POST' })
assert.equal(wrongMethod.status, 405)
assert.equal(wrongMethod.headers?.Allow, 'GET')

const readError = new Error('sheet unavailable')
const readRaw = async () => { throw readError }
for (const failing of [
  new ActiveOrderService(() => ({ ...orderReader, readRaw }), () => ticketReader),
  new ActiveOrderService(() => orderReader, () => ({ ...ticketReader, readRaw })),
]) {
  await assert.rejects(failing.get(), error => error === readError)
}

console.log('active-orders service dry test passed')
