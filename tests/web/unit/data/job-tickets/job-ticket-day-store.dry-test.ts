import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import type { JobTicketDto } from '@/data/job-tickets/job-ticket.service'
import { useJobTicketStore } from '@/data/job-tickets/job-ticket.store'
import { updateWorkOrder } from '@/data/work-orders/work-order.service'
import { invalidate } from '@/shared/api/response-cache'

const store = useJobTicketStore(setActivePinia(createPinia()))
const originalFetch = globalThis.fetch
const firstDate = '2026-12-01'
const secondDate = '2026-12-02'
const ticket = (id: string, status: JobTicketDto['status'] = 'Pending'): JobTicketDto => ({
  id, orderId: 'order-1', laundryItemId: id, scope: 'ITEM', taskCode: 'PCK-STANDARD',
  department: 'Packaging', stepNo: 3, customerId: 'customer-1', orderName: null, dueDate: secondDate,
  specialInstructions: null, notes: null, status, startedAt: null, completedAt: null, scannedBy: null,
  photoEvidenceUrl: null, createdAt: null, createdBy: null, updatedAt: null, updatedBy: null,
  deletedAt: null, deletedBy: null, workMinutes: null, startedBy: null,
})
const requests: Array<{ date: string; reply: (response: Response) => void }> = []
const respond = (index: number, ...tickets: JobTicketDto[]) => {
  requests[index]!.reply(Response.json({ success: true, data: tickets }))
}
const tick = () => new Promise(resolve => setImmediate(resolve))
globalThis.fetch = (input, init) => {
  if (init?.method === 'PATCH') return Promise.resolve(Response.json({ success: true, data: {} }))
  if (init?.method === 'POST') {
    return Promise.resolve(Response.json({
      kind: 'completed',
      advanced: [{
        ticketId: 'shared', laundryItemId: 'shared', status: 'In Progress',
        startedAt: '2026-12-02 10:00:00', startedBy: 'staff-1', completedAt: null,
      }],
      blocked: [], skipped: [], skippedWithoutTag: 0, scoreFailed: 0, autoCompleted: [], reset: [],
    }))
  }
  const url = new URL(String(input), 'http://localhost')
  assert.equal(url.pathname, '/api/job-tickets/department-work')
  const date = url.searchParams.get('date')
  if (!date) return Promise.resolve(Response.json({ success: true, data: [] }))
  assert.equal(url.searchParams.get('department'), 'Packaging')
  return new Promise(reply => requests.push({ date, reply }))
}

try {
  await store.loadDepartment('Packaging')
  const first = store.loadDay('Packaging', firstDate)
  const second = store.loadDay('Packaging', secondDate)
  await tick()
  assert.deepEqual(requests.map(request => request.date), [firstDate, secondDate])
  assert.equal(store.dayLoading, true)
  respond(1, ticket('shared'))
  assert.equal(await second, true)
  assert.equal(store.dayDate, secondDate)
  assert.equal(store.dayLoading, false)
  assert.equal(store.dayTickets[0], store.rows.get('shared'))
  respond(0, ticket('stale'))
  assert.equal(await first, false)
  assert.equal(store.rows.has('stale'), false)
  assert.deepEqual(store.dayTickets.map(row => row.id), ['shared'])

  const refresh = store.loadDay('Packaging', secondDate, true)
  await tick()
  assert.equal(store.dayLoading, false)
  assert.equal(store.dayTickets[0]?.status, 'Pending')
  await store.advanceTickets({
    department: 'Packaging', fromStatus: 'Pending', scannedBy: 'staff-1',
    tickets: [{ ticketId: 'shared', orderId: 'order-1' }],
  })
  respond(2, ticket('shared'), ticket('stale-write'))
  await tick()
  assert.equal(requests.length, 4)
  assert.equal(store.dayTickets[0]?.status, 'In Progress')
  assert.equal(store.rows.has('stale-write'), false)
  respond(3, ticket('shared', 'In Progress'))
  assert.equal(await refresh, true)

  const invalidated = store.loadDay('Packaging', secondDate, true)
  await tick()
  await updateWorkOrder('order-1', { dueDate: '2026-12-04' })
  await tick()
  assert.equal(requests.length, 5, 'invalidation waits for the pending day request')
  respond(4, ticket('stale-invalidation'))
  await tick()
  assert.equal(requests.length, 6)
  assert.equal(store.rows.has('stale-invalidation'), false)
  requests[5]!.reply(Response.json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Offline' } }, { status: 500 }))
  assert.equal(await invalidated, false)
  assert.equal(store.dayError, 'Offline')
  assert.equal(store.dayTickets[0]?.status, 'In Progress')

  const next = store.loadDay('Packaging', firstDate)
  await tick()
  assert.equal(store.dayError, null)
  assert.equal(store.dayLoading, true)
  assert.deepEqual(store.dayTickets, [])
  await store.loadDepartment('Washing')
  invalidate('/api/job-tickets')
  await tick()
  assert.equal(requests.length, 7, 'an inactive department does not reload the day')
  store.clearDay()
  respond(6, ticket('cleared'))
  assert.equal(await next, false)
  assert.equal(store.rows.has('cleared'), false)
  assert.equal(store.dayDate, undefined)
  assert.equal(store.dayLoading, false)
  assert.equal(store.dayError, null)
  const abandoned = store.loadDay('Packaging', secondDate)
  store.clearDay()
  const reopened = store.loadDay('Packaging', secondDate)
  await tick()
  assert.equal(requests.length, 8)
  respond(7, ticket('abandoned'))
  assert.equal(await abandoned, false)
  await tick()
  assert.equal(requests.length, 9, 'reopening the same date gets a separate response')
  assert.equal(store.rows.has('abandoned'), false)
  respond(8, ticket('reopened'))
  assert.equal(await reopened, true)
  assert.deepEqual(store.dayTickets.map(row => row.id), ['reopened'])
  console.log('job-ticket-day-store dry test passed')
} finally {
  store.$dispose()
  globalThis.fetch = originalFetch
}
