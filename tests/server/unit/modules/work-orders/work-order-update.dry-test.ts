import assert from 'node:assert/strict'
import type { z } from 'zod'

import { WorkOrderService, type JobTicketCompletionRepository } from '../../../../../server/modules/work-orders/work-order.service.js'
import { orderFormRowSchema } from '../../../../../server/sheets/OrderForm/OrderForm.db-contract.js'
import type { SheetRepositoryContract } from '../../../../../server/shared/repositories/sheet-repository.contract.js'
import { jobTicketsDbContract, jobTicketsRowSchema } from '../../../../../server/sheets/JobTickets/JobTickets.db-contract.js'
import { buildSheetHeaderMap } from '../../../../../server/shared/repositories/sheet-header-map.js'
import { SheetRepository } from '../../../../../server/shared/repositories/sheet.repository.js'
import type { SheetsApiClient } from '../../../../../server/shared/repositories/sheets-api.client.js'
import { ApiError } from '../../../../../server/shared/http/api-error.js'

type OrderFormDbRow = z.infer<typeof orderFormRowSchema>

class RecordingRepository implements Pick<SheetRepositoryContract<OrderFormDbRow>, 'read' | 'append' | 'update'> {
  readonly updateCalls: Array<{ id: string; data: Partial<OrderFormDbRow> }> = []
  readRows: Array<Partial<OrderFormDbRow>> = []
  readonly events: string[] = []
  failUpdate = false

  async read(): Promise<Array<Partial<OrderFormDbRow>>> {
    this.events.push('header read')
    return this.readRows
  }

  async append(row: Partial<OrderFormDbRow>): Promise<OrderFormDbRow> {
    return orderRow(row)
  }

  async update(id: string, data: Partial<OrderFormDbRow>): Promise<OrderFormDbRow> {
    this.events.push('header write')
    if (this.failUpdate) throw new Error('header failed')
    this.updateCalls.push({ id, data })
    return orderRow({ id, ...data })
  }
}

function orderRow(overrides: Partial<OrderFormDbRow> = {}): OrderFormDbRow {
  return {
    id: 'order-1',
    order_number: null,
    customer_id: 'CUS-1',
    received_date: '2026-09-22',
    due_date: '2026-09-24',
    service_type: 'WSIR',
    status: 'PENDING',
    quantity: 1,
    hangers: null,
    bags: null,
    hangers_image: null,
    bags_image: null,
    form_image: null,
    note: null,
    timestamp: '2026-09-22 10:00:00',
    created_by: 'staff-1',
    updated_at: null,
    updated_by: null,
    invoice_id: null,
    order_name: null,
    order_description: null,
    ...overrides,
  }
}

function createService(repository: RecordingRepository, tickets: JobTicketCompletionRepository): WorkOrderService {
  return new WorkOrderService({
    jobTicketCompletionRepository: () => tickets,
    orderGarmentRepository: () => ({ read: async () => [] }),
    staffReader: async () => new Map(),
    workRateRepository: () => ({ async read() { return [] } }),
    orderFormRepository: () => repository,
    laundryPhotoRepository: () => ({ async read() { return [] } }),
    orderItemRepository: () => ({ async read() { return [] } }),
    jobTicketRepository: () => ({
      async read() { return [] },
      async batchAppend() { return [] },
    }),
  })
}

const repository = new RecordingRepository()
const liveTickets = [
  { id: 'pending', status: 'Pending' },
  { id: 'completed', status: 'Completed', deleted_at: '' },
  { id: 'cancelled', status: 'Cancelled' },
  { id: 'deleted', status: 'In Progress', deleted_at: 'Date(2026,8,22)' },
  { id: '', status: 'Pending' },
] as const
let ticketRows: Awaited<ReturnType<JobTicketCompletionRepository['read']>> = []
let failTickets = false
const batches: Array<Parameters<JobTicketCompletionRepository['updateMany']>[0]> = []
const service = createService(repository, {
  async read(query) {
    repository.events.push('ticket read')
    assert.deepEqual(query, { where: { order_id: 'order-1' } })
    return ticketRows
  },
  async updateMany(updates) {
    repository.events.push('ticket write')
    batches.push(updates)
    if (failTickets) throw new Error('tickets failed')
    return []
  },
})

repository.readRows = [orderRow()]
const updated = await service.update('  order-1  ', { status: 'APPROVED', updatedBy: 'staff-2' })
assert.deepEqual(repository.updateCalls, [
  {
    id: 'order-1',
    data: { status: 'APPROVED', updated_by: 'staff-2' },
  },
])
assert.equal('updated_at' in repository.updateCalls[0]!.data, false)
assert.equal(updated.status, 'APPROVED')
assert.deepEqual(updated.ticketProvisioning, {
  ticketsCreated: 0, scoreFailed: 0,
  skippedGarments: [],
  failure: null,
})

await assert.rejects(
  () => service.update('order-1', { status: 'INVALID', updatedBy: 'staff-2' }),
  (error: unknown) => error instanceof ApiError && error.status === 422,
)
assert.equal(repository.updateCalls.length, 1)

repository.readRows = []
await assert.rejects(
  () => service.update('unknown-order', { status: 'APPROVED', updatedBy: 'staff-2' }),
  (error: unknown) => error instanceof ApiError && error.status === 404,
)
assert.equal(repository.updateCalls.length, 1)

repository.readRows = [orderRow()]
repository.events.length = 0
const fieldsUpdated = await service.update('order-1', {
  receivedDate: '2026-09-23', dueDate: '2026-09-26', quantity: null, updatedBy: 'staff-2',
})
assert.deepEqual(repository.updateCalls[1], {
  id: 'order-1',
  data: { received_date: '2026-09-23', due_date: '2026-09-26', quantity: null, updated_by: 'staff-2' },
})
assert.deepEqual(repository.events, ['header read', 'ticket read', 'header read', 'header write'])
assert.equal(batches.length, 0)
assert.equal(fieldsUpdated.receivedDate, '2026-09-23')
assert.equal(fieldsUpdated.dueDate, '2026-09-26')
assert.equal(fieldsUpdated.quantity, null)
assert.deepEqual(fieldsUpdated.ticketProvisioning, {
  ticketsCreated: 0, scoreFailed: 0, skippedGarments: [], failure: null,
})
await assert.rejects(
  () => service.update('order-1', { updatedBy: 'staff-2' }),
  (error: unknown) => error instanceof ApiError && error.status === 422,
)
assert.equal(repository.updateCalls.length, 2)

const editDate = { dueDate: '2026-10-01', updatedBy: 'staff-2' }
repository.events.length = 0
await assert.rejects(service.update('order-1', { ...editDate, dueDate: '2026-09-31' }), { status: 422 })
await assert.rejects(service.update('order-1', { ...editDate, status: 'INVALID' }), { status: 422 })
await assert.rejects(service.update('order-1', { updatedBy: 'staff-2' }), { status: 422 })
assert.deepEqual(repository.events, [])

repository.readRows = []
await assert.rejects(service.update('order-1', editDate), { status: 404 })
assert.deepEqual(repository.events.splice(0), ['header read'])
repository.readRows = [orderRow(), orderRow()]
await assert.rejects(service.update('order-1', editDate), { status: 409 })
assert.deepEqual(repository.events.splice(0), ['header read'])

repository.readRows = [orderRow({ due_date: 'Date(2026,9,1)' })]
await service.update('order-1', editDate)
assert.deepEqual(repository.events.splice(0), ['header read', 'header read', 'header write'])

repository.readRows = [orderRow()]
ticketRows = [...liveTickets]
failTickets = true
await assert.rejects(service.update('order-1', editDate), /tickets failed/)
assert.deepEqual(repository.events.splice(0), ['header read', 'ticket read', 'ticket write'])
const dueDateBatch = ['pending', 'completed'].map(keyValue => ({
  keyValue, patch: { due_date: editDate.dueDate, updated_by: editDate.updatedBy },
}))
assert.deepEqual(batches[0], dueDateBatch)

failTickets = false
repository.failUpdate = true
await assert.rejects(service.update('order-1', editDate), /header failed/)
assert.deepEqual(repository.events.splice(0), ['header read', 'ticket read', 'ticket write', 'header read', 'header write'])
repository.failUpdate = false
await service.update('order-1', editDate)
assert.deepEqual(repository.events.splice(0), ['header read', 'ticket read', 'ticket write', 'header read', 'header write'])
assert.deepEqual(batches.slice(1), [dueDateBatch, dueDateBatch])

const approved = await service.update('order-1', { ...editDate, status: 'APPROVED' })
assert.equal(approved.status, 'APPROVED')
assert.deepEqual(approved.ticketProvisioning, updated.ticketProvisioning)
assert.deepEqual(repository.events.splice(0), ['header read', 'ticket read', 'ticket write', 'header read', 'header write', 'header read'])

const completed = await service.update('order-1', { ...editDate, status: 'COMPLETED' })
assert.equal(completed.status, 'COMPLETED')
assert.deepEqual(repository.events.splice(0), ['header read', 'ticket read', 'ticket write', 'header read', 'header write', 'ticket read', 'ticket write'])
assert.deepEqual(batches.at(-2), dueDateBatch)
assert.deepEqual(batches.at(-1)?.map(update => [update.keyValue, update.patch.status]), [['pending', 'Completed']])

const columns = Object.keys(jobTicketsRowSchema.shape)
const header = buildSheetHeaderMap(columns, columns, 'id')
let sheetWrites = 0
const dateTransport = new SheetRepository<z.infer<typeof jobTicketsRowSchema>>({
  contract: { ...jobTicketsDbContract, spreadsheetId: 'TEST_DUE_DATE_SPREADSHEET' },
  sheetHeaderMapLoader: { load: async () => header },
  sheetsApiClient: {
    async readColumn() { return [['id'], ['pending']] },
    async updateCells(ranges: Parameters<SheetsApiClient['updateCells']>[0], option: string) {
      sheetWrites += 1
      assert.equal(option, 'USER_ENTERED')
      const column = header.letterByName.due_date
      assert.deepEqual(ranges.find(range => range.range === `JobTickets!${column}2:${column}2`)?.values, [[editDate.dueDate]])
    },
    async readRanges() { return [[['pending']]] },
  } as unknown as SheetsApiClient,
})
await createService(repository, {
  read: async () => [liveTickets[0]],
  updateMany: updates => dateTransport.updateMany(updates),
}).update('order-1', editDate)
assert.equal(sheetWrites, 1)

console.log('work-order update dry test passed')
