import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { useJobTicketStore } from '@/data/job-tickets/job-ticket.store'
import type { JobTicketDto } from '@/data/job-tickets/job-ticket.service'
import { invalidate } from '@/shared/api/response-cache'

const ticket = (id: string, orderId = 'order-1', status: JobTicketDto['status'] = 'Pending'): JobTicketDto => ({
  id, orderId, laundryItemId: id, scope: 'ITEM', taskCode: 'PCK-STANDARD', department: 'Packaging', stepNo: 3,
  customerId: 'customer-1', orderName: null, dueDate: null, specialInstructions: null, notes: null, status,
  startedAt: null, completedAt: null, scannedBy: null, photoEvidenceUrl: null, createdAt: null, createdBy: null,
  updatedAt: null, updatedBy: null, deletedAt: null, deletedBy: null,
})
const calls: URL[] = []
let deferred: Promise<void> | undefined
let fail = false
let routeChanges = false
const originalFetch = globalThis.fetch
setActivePinia(createPinia())
const store = useJobTicketStore()
globalThis.fetch = (async (input, init) => {
  const url = new URL(String(input), 'http://localhost')
  calls.push(url)
  if (init?.method === 'POST') {
    const payload = JSON.parse(String(init.body))
    const advanced = { ticketId: 'shared', laundryItemId: 'shared', status: 'In Progress', startedAt: '2026-10-09 10:00:00', startedBy: 'staff-1', completedAt: null }
    const data = { kind: 'completed', advanced: [advanced], blocked: [], skipped: [], skippedWithoutTag: 0, skippedSameGarment: 0, skippedStatusChanged: 0, scoreFailed: 0,
      autoCompleted: routeChanges ? [{ ticketId: 'washing', laundryItemId: 'washing', department: 'Washing' }] : [], reset: [] }
    assert.equal(payload.scannedBy, 'staff-1')
    return Response.json(data)
  }
  const orderId = url.searchParams.get('orderId')
  if (orderId === 'order-1' && deferred) await deferred
  if (fail && orderId) return Response.json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Offline' } }, { status: 500 })
  if (!orderId) assert.equal(url.pathname, '/api/job-tickets/department-work')
  const department = url.searchParams.get('department')
  const data = orderId ? [ticket(orderId === 'order-1' ? 'shared' : `${orderId}-shared`, orderId), { ...ticket(orderId === 'order-1' ? 'older' : `${orderId}-older`, orderId, 'Completed'), completedAt: '2020-01-01 10:00:00' }]
    : department === 'Packaging' ? [ticket('shared')] : [{ ...ticket('washing'), department: 'Washing' }]
  return Response.json({ success: true, data, meta: { pagination: { page: 1, perPage: 500 } } })
}) as typeof fetch

try {
  await store.loadDepartment('Packaging')
  assert.deepEqual(store.tickets.map(row => row.id), ['shared'])
  assert.equal(store.rows.has('washing'), false)
  assert.deepEqual(calls.map(url => [url.pathname, url.searchParams.get('department')]), [['/api/job-tickets/department-work', 'Packaging']])
  const beforeSwitch = calls.length
  await store.loadDepartment('Washing')
  assert.deepEqual(store.tickets.map(row => row.id), ['washing'])
  await store.loadDepartment('Packaging')
  assert.equal(calls.length, beforeSwitch + 1, 'only opening a new department makes a request')
  let release!: () => void
  deferred = new Promise<void>(resolve => { release = resolve })
  const pending = store.loadOrder('order-1')
  assert.equal(store.orderView('order-1').loading, true)
  assert.deepEqual(store.orderTickets('order-1', 'Packaging').map(row => row.id), ['shared'])
  assert.equal(store.orderTickets('order-1')[0], store.tickets[0])
  assert.equal(store.loading, false)
  release()
  await pending
  deferred = undefined
  assert.deepEqual(store.orderTickets('order-1').map(row => row.id), ['shared', 'older', 'washing'])
  assert.deepEqual(store.tickets.map(row => row.id), ['shared'])
  assert.equal(store.tickets[0], store.orderTickets('order-1')[0])
  for (const write of [
    () => store.startOrder({ orderId: 'order-1', department: 'Packaging', scannedBy: 'staff-1' }),
    () => store.advanceTickets({ department: 'Packaging', fromStatus: 'Pending', scannedBy: 'staff-1', tickets: [{ ticketId: 'shared', orderId: 'order-1' }] }),
  ]) {
    const row = store.tickets[0]
    await write()
    assert.equal(store.tickets[0], row)
    assert.equal(store.orderTickets('order-1')[0], row)
    assert.equal(row.status, 'In Progress')
    assert.equal(row.scannedBy, 'staff-1')
    row.status = 'Pending'
  }
  for (const write of [
    () => store.startOrder({ orderId: 'order-1', department: 'Packaging', scannedBy: 'staff-1' }),
    () => store.advanceTickets({ department: 'Packaging', fromStatus: 'Pending', scannedBy: 'staff-1', tickets: [{ ticketId: 'shared', orderId: 'order-1' }] }),
  ]) {
    routeChanges = true
    calls.length = 0
    await write()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls.filter(url => url.pathname.endsWith('/department-work')).map(url => url.searchParams.get('department')), ['Packaging'])
    assert.equal(store.tickets[0]?.status, 'Pending', 'the active board shows the reloaded row')
    await store.loadDepartment('Washing')
    assert.equal(calls.at(-1)?.searchParams.get('department'), 'Washing', 'the inactive department was marked stale')
    await store.loadDepartment('Packaging')
  }
  routeChanges = false
  await store.loadOrder('unused', 'Logistics')
  assert.equal(store.rows.has('older'), true)
  const releaseFirst = store.retainOrder('order-1')
  const releaseSecond = store.retainOrder('order-1')
  const releaseLogistics = store.retainOrder('visible', 'Logistics')
  releaseFirst()
  releaseFirst()
  calls.length = 0
  invalidate('/api/job-tickets')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls.filter(url => url.pathname.endsWith('/department-work')).map(url => url.searchParams.get('department')), ['Packaging'])
  assert.deepEqual(calls.filter(url => url.searchParams.has('orderId')).map(url => [url.searchParams.get('orderId'), url.searchParams.get('department')]), [['order-1', null], ['visible', 'Logistics']])
  assert.ok(calls.filter(url => url.searchParams.has('orderId')).every(url => url.searchParams.get('perPage') === '500'))
  releaseSecond()
  releaseLogistics()
  store.releaseDepartment()
  calls.length = 0
  invalidate('/api/job-tickets')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.length, 0)
  store.activateDepartment('Packaging')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(store.tickets.map(row => row.id), ['shared'])
  fail = true
  await assert.rejects(store.loadOrder('failed'))
  assert.equal(store.orderView('failed').loading, false)
  assert.ok(store.orderView('failed').error)
  assert.equal(store.error, null)
  fail = false
  await store.loadOrder('failed')
  assert.equal(store.orderView('failed').error, null)
  assert.equal(store.orderView('failed').truncated, false)
  console.log('job-ticket-store.dry-test: OK (shared rows, isolated views, cached getter, writes, active invalidation, errors)')
} finally {
  store.$dispose()
  globalThis.fetch = originalFetch
}
