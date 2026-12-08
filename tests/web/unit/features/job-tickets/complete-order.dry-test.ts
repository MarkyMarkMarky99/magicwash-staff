import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createPinia, setActivePinia } from 'pinia'
import { computed, effectScope, nextTick, reactive, ref, watch } from 'vue'
import { parse } from '@vue/compiler-sfc'
import { transpileModule, ScriptTarget } from 'typescript'
import { usesDepartmentRouteSync } from '@shared/job-tickets/department-work'
import { ApiError } from '@/shared/api/api-client'
import { useJobTicketStore } from '@/data/job-tickets/job-ticket.store'
import type { JobTicketDto } from '@/data/job-tickets/job-ticket.service'
import * as departmentWork from '@/features/job-tickets/department-work'
import * as ticketItemType from '@/features/job-tickets/ticket-item-type'
import { useScanNotice } from '@/features/job-tickets/composables/useScanNotice'

const source = readFileSync(new URL('../../../../../src/features/job-tickets/pages/DepartmentWorkPage.vue', import.meta.url), 'utf8')
const sfc = parse(source).descriptor
const script = sfc.scriptSetup!.content.replace(/^import .*$/gm, '')
const code = transpileModule(script, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText
const template = sfc.template!.content
const completeButton = template.split('\n').find(line => line.includes('v-if="showCompleteOrder"'))!
const startButton = template.split('\n').find(line => line.includes('v-if="showStartOrder"'))!
assert.match(completeButton, /@click\.stop="completeOrderId = order.orderId"/)
assert.match(completeButton, /:disabled="syncingOrderIds.has\(order.orderId\) \|\| sending"/)
assert.equal(completeButton.match(/class="([^"]*)"/)![1], startButton.match(/class="([^"]*)"/)![1])
assert.match(startButton, /@click="startOrder\(order.orderId\)"/)
assert.match(template, /<ConfirmOverlay .*Complete all \$\{completeOrderJobs.length\} open jobs of order \$\{completeOrderId\} in \$\{department\?\.label\}\? This skips the workflow and gives no score\./)

const job = (id: string, status: JobTicketDto['status'] = 'Pending'): JobTicketDto => ({
  id, orderId: '123', laundryItemId: id, scope: 'ITEM', department: 'Packaging', taskCode: 'PCK-STANDARD',
  stepNo: 3, status, startedAt: null, completedAt: null, scannedBy: null, updatedBy: null,
  customerId: null, orderName: null, dueDate: null, specialInstructions: null, notes: null,
  photoEvidenceUrl: null, createdAt: null, createdBy: null, updatedAt: null, deletedAt: null,
  deletedBy: null, workMinutes: 5,
})
const savedQueueKey = 'department-work:scan-queue:Packaging:In Progress'
function harness(savedQueue?: unknown) {
  const scope = effectScope()
  const route = reactive({ params: { department: 'packaging' }, query: { status: 'IN PROGRESS' }, name: 'department-work' })
  const auth = reactive({ canComplete: true })
  const requests: unknown[] = []
  const navigation: unknown[] = []
  const tickets = ref([job('pending'), job('progress', 'In Progress'), { ...job('no-tag'), laundryItemId: null },
    { ...job('weight'), scope: 'ORDER' as const, taskCode: 'PCK-WEIGHT-KG' }, job('done', 'Completed')])
  let result: unknown = { kind: 'completed', completed: ['pending', 'progress', 'no-tag'].map(ticketId => ({ ticketId })) }
  const refreshes: unknown[] = []
  const savedQueues = new Map<string, string>()
  if (savedQueue !== undefined) savedQueues.set(savedQueueKey, JSON.stringify(savedQueue))
  const timers = new Map<number, { run: () => void; delay: number }>()
  let nextTimer = 0
  let advance = async (_payload: unknown): Promise<unknown> => ({ kind: 'completed', advanced: [], blocked: [], skipped: [], scoreFailed: 0, autoCompleted: [], reset: [] })
  let scanGun!: (value: string) => void
  let leave!: () => boolean | void
  let update!: (to: { params: typeof route.params; query: { status: string; scan?: string } }) => boolean | void
  const dependencies = {
    ...departmentWork, usesDepartmentRouteSync, ApiError, computed, nextTick, ref, watch,
    useScannerGunInput: (onScan: (value: string) => void) => { scanGun = onScan }, useScanNotice,
    useCan: () => (method: string) => method === 'GET' || auth.canComplete, useItemsStore: () => ({ items: [], loading: false, load: async () => {} }), ...ticketItemType, useCustomerStore: () => ({ customers: [] }),
    useJobTicketStore: () => ({
      get tickets() { return tickets.value },
      loadDepartment: async (...args: unknown[]) => { refreshes.push(args); return true },
      releaseDepartment: () => {},
      clearDay: () => {},
      loadDay: async () => true,
      advanceTickets: async (payload: unknown) => { requests.push(payload); return advance(payload) },
      completeOrder: async (payload: unknown) => { requests.push(payload); if (result instanceof Error) throw result; return await result },
    }),
    useRoute: () => route, useRouter: () => ({
      push: async (value: unknown) => { navigation.push(value) },
      replace: async () => {}, back: () => {},
    }),
    onActivated: () => {}, onDeactivated: () => {}, onBeforeUnmount: () => {},
    onBeforeRouteLeave: (guard: typeof leave) => { leave = guard },
    onBeforeRouteUpdate: (guard: typeof update) => { update = guard },
    setTimeout: (run: () => void, delay: number) => { timers.set(++nextTimer, { run, delay }); return nextTimer },
    clearTimeout: (id: number) => { timers.delete(id) },
    currentActor: () => 'staff-id', formatSheetDate: () => '', feedback: () => {}, primeFeedbackAudio: () => {},
    presentStartOrderResult: () => ({ tone: 'success', message: 'Started' }),
    localStorage: {
      getItem: (key: string) => savedQueues.get(key),
      setItem: (key: string, value: string) => savedQueues.set(key, value),
      removeItem: (key: string) => savedQueues.delete(key),
    },
  }
  const page = scope.run(() => new Function(...Object.keys(dependencies),
    code + '; return { showStartOrder, showCompleteOrder, completeOrderId, completeOrderJobs, completeOrder, sendConfirmed, syncingOrderIds, selectedTicketIds, scannedTicketIds, pendingQueue, inFlightBatch, pageNotice, handleScan, clearSelection, toggleTicket };')(...Object.values(dependencies)))!
  return {
    page, route, auth, tickets, requests, refreshes, navigation, scope, scanGun, savedQueues, leave, update,
    setResult(value: unknown) { result = value },
    setAdvance(next: typeof advance) { advance = next },
    runTimer(delay: number) {
      const match = [...timers].find(([, timer]) => timer.delay === delay)
      assert.ok(match, `expected a timer after ${delay} ms`)
      timers.delete(match[0])
      match[1].run()
    },
  }
}
const gun = harness()
gun.scanGun('progress')
assert.deepEqual([...gun.page.selectedTicketIds.value], ['progress'])
const queuedGun = { ticketId: 'progress', orderId: '123', tag: 'progress', observedStatus: 'In Progress', source: 'gun' }
assert.deepEqual(gun.page.pendingQueue.value, [queuedGun])
const queueBeforeDuplicate = gun.page.pendingQueue.value
gun.scanGun('progress')
assert.equal(gun.page.pendingQueue.value, queueBeforeDuplicate)
assert.deepEqual(gun.page.pageNotice.value, { title: 'progress', customerName: '123', message: 'Already queued', tone: 'warning', scan: { customerIndex: null, photoUrl: null, matched: true } })
assert.deepEqual(gun.page.scannedTicketIds.value, ['progress'])
gun.page.toggleTicket(gun.tickets.value[1])
assert.deepEqual(gun.page.pendingQueue.value, [], 'deselecting a gun scan removes it from pending work')
gun.scanGun('progress')
gun.page.clearSelection()
assert.deepEqual(gun.page.pendingQueue.value, [], 'Clear selection removes gun scans from pending work')
gun.scope.stop()

const flow = harness()
flow.tickets.value = Array.from({ length: 12 }, (_, index) => job(`tag-${index}`, 'In Progress'))
let rejectBatch!: (error: Error) => void
flow.setAdvance(() => new Promise((_resolve, reject) => { rejectBatch = reject }))
for (let index = 0; index < 9; index++) flow.scanGun(`tag-${index}`)
assert.equal(flow.requests.length, 0)
assert.equal(flow.leave(), undefined, 'pending work stays on the device when leaving')
flow.page.handleScan('tag-9')
assert.equal(flow.requests.length, 1)
assert.equal(flow.page.inFlightBatch.value.length, 10)
assert.equal(flow.leave(), false)
assert.equal(flow.update({ params: flow.route.params, query: { status: 'PENDING' } }), false)
assert.equal(flow.update({ params: flow.route.params, query: { ...flow.route.query, scan: '1' } }), undefined)
flow.scanGun('tag-0')
assert.equal(flow.page.pageNotice.value.message, 'Already queued')
flow.scanGun('tag-10')
assert.equal(flow.requests.length, 1)
assert.deepEqual(flow.page.pendingQueue.value.map((entry: { ticketId: string }) => entry.ticketId), ['tag-10'])
const saved = JSON.parse(flow.savedQueues.get(savedQueueKey)!)
assert.equal(saved.version, 2)
assert.equal(saved.sent.length, 10)
assert.deepEqual(saved.unsent.map((entry: { ticketId: string }) => entry.ticketId), ['tag-10'])
const settle = () => new Promise(resolve => setImmediate(resolve))
rejectBatch(new SyntaxError('Unreadable response'))
await settle()
assert.equal(flow.refreshes.length, 1, 'uncertain batches wait before refresh')
assert.equal(flow.page.inFlightBatch.value.length, 10)
flow.page.handleScan('tag-11')
flow.tickets.value[0]!.status = 'Completed'
flow.runTimer(5_000)
await settle()
assert.deepEqual(flow.refreshes[1], ['Packaging', true, { background: true }])
assert.equal(flow.page.inFlightBatch.value.length, 0)
assert.equal(flow.requests.length, 1, 'uncertain jobs are not resent')
assert.equal(flow.page.pageNotice.value.message, 'Check and rescan 9 garments')
assert.deepEqual(flow.page.pendingQueue.value.map((entry: { ticketId: string }) => entry.ticketId), ['tag-10', 'tag-11'])

flow.setAdvance(async () => ({ kind: 'write_failed', certainty: 'rejected' }))
flow.runTimer(departmentWork.AUTO_SUBMIT_IDLE_MS)
await settle()
assert.equal(flow.requests.length, 2)
assert.equal(flow.page.pendingQueue.value.length, 2, 'rejected batches return intact')
assert.equal(flow.page.pageNotice.value.tone, 'error')
flow.setAdvance(async () => ({ kind: 'completed', advanced: [], blocked: [], skipped: [], scoreFailed: 0, autoCompleted: [], reset: [] }))
flow.page.sendConfirmed()
await settle()
assert.equal(flow.requests.length, 3)
assert.equal(flow.page.pendingQueue.value.length, 0)
assert.equal(flow.savedQueues.has(savedQueueKey), false)
flow.scope.stop()

const oldQueue = harness([
  { ticketId: 'pending', orderId: '123', tag: 'pending' },
  { ticketId: 'done', orderId: '123', tag: 'done' },
])
await settle()
assert.equal(oldQueue.requests.length, 0)
assert.deepEqual(oldQueue.page.pendingQueue.value, [])
assert.equal(oldQueue.page.pageNotice.value.message, 'Check and rescan 1 garments')
assert.equal(oldQueue.savedQueues.has(savedQueueKey), false)
oldQueue.scope.stop()

const restored = harness({
  version: 2,
  sent: [{ ticketId: 'pending', orderId: '123', tag: 'pending', observedStatus: 'Pending' }],
  unsent: [queuedGun],
})
await settle()
assert.equal(restored.requests.length, 0)
assert.deepEqual(restored.page.pendingQueue.value, [queuedGun])
assert.equal(restored.page.pageNotice.value.message, 'Check and rescan 1 garments')
assert.deepEqual(JSON.parse(restored.savedQueues.get(savedQueueKey)!), { version: 2, sent: [], unsent: [queuedGun] })
restored.scope.stop()

const ui = harness()
for (const department of ['washing', 'drycleaning', 'ironing', 'packaging', 'logistics']) {
  ui.route.params.department = department
  for (const canComplete of [false, true]) {
    ui.auth.canComplete = canComplete
    for (const status of ['ALL', 'PENDING', 'IN PROGRESS', 'COMPLETED']) {
      ui.route.query.status = status
      assert.equal(ui.page.showCompleteOrder.value, canComplete && status === 'IN PROGRESS')
      assert.equal(ui.page.showStartOrder.value, department !== 'logistics' && ['ALL', 'PENDING'].includes(status))
    }
  }
}
ui.route.params.department = 'packaging'
ui.route.query.status = 'IN PROGRESS'
ui.auth.canComplete = true
await nextTick()
ui.page.completeOrderId.value = '123'
assert.deepEqual(ui.page.completeOrderJobs.value.map((ticket: JobTicketDto) => ticket.id), ['pending', 'progress', 'no-tag'])
assert.equal(ui.requests.length, 0, 'opening confirmation never writes')
ui.auth.canComplete = false
await ui.page.completeOrder()
assert.equal(ui.requests.length, 0, 'lost admin access cannot submit')
ui.auth.canComplete = true
let finish!: (value: unknown) => void
ui.setResult(new Promise(resolve => { finish = resolve }))
ui.page.toggleTicket(ui.tickets.value[1])
const saving = ui.page.completeOrder()
await ui.page.sendConfirmed()
assert.deepEqual(ui.requests, [{ orderId: '123', department: 'Packaging' }])
assert.equal(ui.page.syncingOrderIds.value.has('123'), true)
assert.equal(ui.page.completeOrderId.value, null)
ui.page.completeOrderId.value = '123'
await ui.page.completeOrder()
assert.equal(ui.requests.length, 1, 'saving blocks duplicate submission')
finish({ kind: 'completed', completed: [{ ticketId: 'progress' }] })
await saving
assert.equal(ui.page.syncingOrderIds.value.size, 0)
assert.equal(ui.page.selectedTicketIds.value.size, 0)
assert.equal(ui.page.pageNotice.value.message, '1 completed · No score given')
assert.equal(ui.navigation.length, 0)
ui.route.params.department = 'logistics'
ui.tickets.value = [{ ...job('bag', 'In Progress'), department: 'Logistics', scope: 'ORDER', taskCode: 'LOG-BAG' }]
await nextTick()
ui.page.completeOrderId.value = '123'
ui.setResult({ kind: 'write_failed', certainty: 'unknown' })
await ui.page.completeOrder()
assert.deepEqual(ui.requests.at(-1), { orderId: '123', department: 'Logistics' })
assert.equal(ui.navigation.length, 0, 'Logistics Complete never opens bag page')
assert.match(ui.page.pageNotice.value.message, /Check the order/)
ui.scope.stop()

setActivePinia(createPinia())
const store = useJobTicketStore()
store.rows.set('pending', job('pending'))
const shared = store.rows.get('pending')!
const originalFetch = globalThis.fetch
let status = 200
let response: unknown = { kind: 'completed', scannedBy: 'server-admin', completed: [{
  ticketId: 'pending', status: 'Completed', startedAt: '2026-10-09 12:00:00', startedBy: 'server-admin', completedAt: '2026-10-09 12:00:00',
}] }
globalThis.fetch = (async (input, init) => {
  assert.equal(String(input), '/api/job-tickets/complete-order')
  assert.equal(init?.method, 'POST')
  assert.deepEqual(JSON.parse(String(init?.body)), { orderId: '123', department: 'Packaging' })
  return Response.json(response, { status })
}) as typeof fetch
try {
  await store.completeOrder({ orderId: '123', department: 'Packaging' })
  assert.equal(store.rows.get('pending'), shared, 'patch preserves shared row identity')
  assert.equal(store.orderTickets('123')[0], shared)
  assert.equal(shared.status, 'Completed')
  assert.equal(shared.startedAt, '2026-10-09 12:00:00')
  assert.equal(shared.completedAt, '2026-10-09 12:00:00')
  assert.equal(shared.scannedBy, 'server-admin')
  assert.equal(shared.updatedBy, 'server-admin')
  for (const [certainty, httpStatus] of [['rejected', 502], ['unknown', 500]] as const) {
    shared.status = 'Pending'
    status = httpStatus
    response = { kind: 'write_failed', certainty }
    assert.deepEqual(await store.completeOrder({ orderId: '123', department: 'Packaging' }), response)
    assert.equal(shared.status, 'Pending', 'failed writes never patch rows')
  }
  status = 403
  response = { error: { code: 'FORBIDDEN', message: 'Forbidden' } }
  await assert.rejects(store.completeOrder({ orderId: '123', department: 'Packaging' }))
} finally {
  globalThis.fetch = originalFetch
  store.$dispose()
}
console.log('complete-order.dry-test: OK')
