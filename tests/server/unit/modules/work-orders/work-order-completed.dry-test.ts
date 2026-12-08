import assert from 'node:assert/strict'
import type { z } from 'zod'

import { WorkOrderService } from '../../../../../server/modules/work-orders/work-order.service.js'
import { orderFormRowSchema } from '../../../../../server/sheets/OrderForm/OrderForm.db-contract.js'
import type { SheetRepositoryContract } from '../../../../../server/shared/repositories/sheet-repository.contract.js'

type OrderFormDbRow = z.infer<typeof orderFormRowSchema>

class RecordingRepository implements Pick<SheetRepositoryContract<OrderFormDbRow>, 'read' | 'append' | 'update'> {
  readonly updateCalls: Array<{ id: string; data: Partial<OrderFormDbRow> }> = []
  readRows: Array<Partial<OrderFormDbRow>> = []

  async read(): Promise<Array<Partial<OrderFormDbRow>>> {
    return this.readRows
  }

  async append(row: Partial<OrderFormDbRow>): Promise<OrderFormDbRow> {
    return orderRow(row)
  }

  async update(id: string, data: Partial<OrderFormDbRow>): Promise<OrderFormDbRow> {
    this.updateCalls.push({ id, data })
    const updated = orderRow({ ...this.readRows[0], id, ...data })
    this.readRows = [updated]
    return updated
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

const repository = new RecordingRepository()
repository.readRows = [orderRow()]
const timestamp = '2026-10-08 12:34:56'
const openRows = [
  { id: 'pending-null', status: 'Pending' as const, deleted_at: null, started_at: null, scanned_by: 'old-worker', work_minutes: 12, department: 'Logistics' as const, scope: 'ORDER' as const, item_id: null },
  { id: 'pending-empty', status: 'Pending' as const, deleted_at: '', started_at: '', work_minutes: 8, department: 'Packaging' as const, scope: 'ORDER' as const, item_id: null },
  { id: 'in-progress', status: 'In Progress' as const, started_at: '2026-10-07 09:00:00', started_by: 'starter', work_minutes: 15, scanned_by: 'ironer', department: 'Ironing' as const, scope: 'ITEM' as const, item_id: null },
  { id: 'completed', status: 'Completed' as const },
  { id: 'cancelled', status: 'Cancelled' as const },
  { id: 'deleted', status: 'Pending' as const, deleted_at: '2026-10-07 09:00:00' },
]
let reads = 0
let batches = 0
let earnWrites = 0
let failure: 'read' | 'write' | null = null
const closed = new Set<string>()
const service = new WorkOrderService({
    orderGarmentRepository: () => ({ read: async () => [] }),
  orderFormRepository: () => repository,
  now: () => new Date('2026-10-08T05:34:56Z'),
  jobTicketCompletionRepository: () => ({ async read(query) {
    reads++
    assert.deepEqual(query, { where: { order_id: 'order-1' } })
    if (failure === 'read') throw new Error('read failed')
    return openRows.filter(row => !closed.has(row.id))
  }, async updateMany(updates) {
    batches++
    const expected = [
      { keyValue: 'pending-null', patch: { status: 'Completed', completed_at: timestamp, started_at: timestamp, started_by: 'driver', scanned_by: 'driver', updated_by: 'driver' } },
      { keyValue: 'pending-empty', patch: { status: 'Completed', completed_at: timestamp, started_at: timestamp, started_by: 'driver', scanned_by: 'driver', updated_by: 'driver' } },
      { keyValue: 'in-progress', patch: { status: 'Completed', completed_at: timestamp, scanned_by: 'driver', updated_by: 'driver' } },
    ]
    assert.deepEqual(updates, expected.filter(update => !closed.has(update.keyValue)))
    assert.ok(updates.every(update => update.patch.scanned_by === 'driver'))
    if (failure === 'write') {
      closed.add(updates[0]!.keyValue as string)
      throw new Error('write failed after first ticket')
    }
    for (const update of updates) closed.add(update.keyValue as string)
    return []
  } }),
  workTransactionRepository: () => ({ async batchAppend() { earnWrites++; return [] } }),
  jobTicketRepository: () => ({ async read() { return [] }, async batchAppend() { throw new Error('unexpected provisioning') } }),
  laundryPhotoRepository: () => ({ async read() { return [] } }),
  orderItemRepository: () => ({ async read() { return [] } }),
  workRateRepository: () => ({ async read() { return [] } }),
  staffReader: async () => new Map(),
})
const result = await service.update('order-1', { status: 'COMPLETED', updatedBy: 'driver' })
assert.equal(result.status, 'COMPLETED')
assert.deepEqual(result.ticketProvisioning, { ticketsCreated: 0, scoreFailed: 0, skippedGarments: [], failure: null })
assert.equal(batches, 1)
assert.equal(earnWrites, 0)
const originalError = console.error
const logs: unknown[][] = []
try {
  console.error = (...args) => logs.push(args)
  closed.clear()
  const completion = { status: 'COMPLETED', updatedBy: 'driver' }
  failure = 'read'
  await assert.rejects(service.update('order-1', completion), {
    status: 500, details: { orderId: 'order-1' },
  })
  failure = 'write'
  await assert.rejects(service.update('order-1', completion), {
    status: 500, details: { orderId: 'order-1', failedTicketIds: ['pending-empty', 'in-progress'] },
  })
  assert.equal(repository.readRows[0]?.status, 'COMPLETED')
  assert.deepEqual([...closed], ['pending-null'])
  failure = null
  assert.deepEqual(await service.update('order-1', completion), result)
  assert.deepEqual([...closed], ['pending-null', 'pending-empty', 'in-progress'])
  const afterRetry = batches
  await service.update('order-1', completion)
  assert.equal(batches, afterRetry)
} finally { console.error = originalError }
assert.equal(logs.length, 2)
assert.ok(logs.every(args => args[0] === 'Failed to close open tickets for completed order'))
assert.equal(earnWrites, 0)
const beforeReads = reads
const beforeBatches = batches
await service.update('order-1', { status: 'APPROVED', updatedBy: 'driver' })
await service.update('order-1', { status: 'CANCELLED', updatedBy: 'driver' })
assert.equal(reads, beforeReads)
assert.equal(batches, beforeBatches)
assert.equal(earnWrites, 0)
const emptyService = new WorkOrderService({
  orderFormRepository: () => repository,
  jobTicketCompletionRepository: () => ({ async read() { return [] }, async updateMany() { throw new Error('unexpected empty batch') } }),
})
await emptyService.update('order-1', { status: 'COMPLETED', updatedBy: 'driver' })
console.log('work-order completed dry test passed')
