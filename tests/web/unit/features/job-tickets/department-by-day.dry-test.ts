import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { computed, effectScope, nextTick, reactive, ref, watch } from 'vue'
import { parse } from '@vue/compiler-sfc'
import { transpileModule, ScriptTarget } from 'typescript'
import type { JobTicketDto } from '@/data/job-tickets/job-ticket.service'
import * as departmentWork from '@/features/job-tickets/department-work'
import * as ticketItemType from '@/features/job-tickets/ticket-item-type'
import { useScanNotice } from '@/features/job-tickets/composables/useScanNotice'
import { formatSheetDate, getSheetDateCalendar, todaySheetDate } from '@/shared/utils/sheet-date'

const source = readFileSync(new URL('../../../../../src/features/job-tickets/pages/DepartmentWorkPage.vue', import.meta.url), 'utf8')
const sfc = parse(source).descriptor
const code = transpileModule(sfc.scriptSetup!.content.replace(/^import .*$/gm, ''), { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText
const template = sfc.template!.content

const toggle = template.split('\n').find(line => line.includes('aria-label="By day"'))!
assert.match(template, /<div v-if="isPackaging" [^>]*>\s*<button type="button"/)
assert.match(toggle, /:aria-pressed="!!dayDate"/)
assert.match(toggle, /<span class="material-symbols-outlined text-\[16px\]" aria-hidden="true">calendar_month<\/span>/)
assert.match(template, /<DateTabs /)
assert.match(template, /:empty-text="dayDate \? 'No jobs on this day' : 'No jobs with this status'"/)

const job = (id: string, orderId: string, status: JobTicketDto['status'], fields: Partial<JobTicketDto> = {}): JobTicketDto => ({
  id, orderId, laundryItemId: id, scope: 'ITEM', department: 'Packaging', taskCode: 'PCK-STANDARD',
  stepNo: 3, status, startedAt: null, completedAt: null, scannedBy: null, updatedBy: null,
  customerId: null, orderName: null, dueDate: '2026-12-03', specialInstructions: null, notes: null,
  photoEvidenceUrl: null, createdAt: null, createdBy: null, updatedAt: null, deletedAt: null,
  deletedBy: null, workMinutes: 5, ...fields,
})

function harness(query: Record<string, string>, department = 'packaging') {
  const route = reactive({ params: { department }, query })
  const replaced: unknown[] = []
  const calls: unknown[][] = []
  const store = reactive({
    tickets: [] as JobTicketDto[], loading: false, error: null as string | null, truncated: false,
    dayDate: undefined as string | undefined, dayTickets: [] as JobTicketDto[], dayLoading: false, dayError: null as string | null,
    loadDepartment: async (...args: unknown[]) => { calls.push(['department', ...args]); return true },
    loadDay: async (...args: unknown[]) => { calls.push(['day', ...args]); return true },
    clearDay: () => { calls.push(['clear']) },
    activateDepartment: () => {}, releaseDepartment: () => {},
  })
  const dependencies = {
    ...departmentWork, computed, nextTick, ref, watch, formatSheetDate, getSheetDateCalendar, todaySheetDate,
    useScannerGunInput: () => {}, useScanNotice,
    useCan: () => (method: string) => method === 'GET', useItemsStore: () => ({ items: [], loading: false, load: async () => {} }), ...ticketItemType, useCustomerStore: () => ({ customers: [] }),
    useJobTicketStore: () => store,
    useRoute: () => route, useRouter: () => ({ push: async () => {}, replace: async (to: unknown) => { replaced.push(to) }, back: () => {} }),
    onActivated: () => {}, onDeactivated: () => {}, onBeforeUnmount: () => {}, onBeforeRouteLeave: () => {}, onBeforeRouteUpdate: () => {},
    localStorage: { getItem: () => null, removeItem: () => {}, setItem: () => {} },
  }
  const scope = effectScope()
  const page = scope.run(() => new Function(...Object.keys(dependencies),
    `${code}; return { dayDate, counts, visibleOrders, showStartOrder, listLoading, listError, packedText, changeDay, departmentTickets };`)(...Object.values(dependencies)))!
  return { page, route, store, calls, replaced, scope }
}

const a1 = job('a1', 'order-a', 'Pending')
const b1 = job('b1', 'order-b', 'Completed', { dueDate: '2026-12-09', startedAt: '2026-12-01 09:00:00', completedAt: '2026-12-02 16:00:00' })
const b2 = job('b2', 'order-b', 'Completed', { dueDate: '2026-12-09', startedAt: '2026-12-01 09:00:00', completedAt: '2026-12-01 16:00:00' })
const c1 = job('c1', 'order-c', 'Pending')
const c2 = job('c2', 'order-c', 'Completed', { completedAt: '2026-12-02 10:00:00' })

const day = harness({ date: '2026-12-02', status: 'PENDING' })
day.store.tickets = [a1, b1, b2]
day.store.dayDate = '2026-12-02'
day.store.dayTickets = [c1, c2]
assert.equal(day.page.dayDate.value, '2026-12-02')
assert.deepEqual(day.calls.slice(0, 2).map(call => call.join(':')), ['department:Packaging:false', 'day:Packaging:2026-12-02:false'])
assert.deepEqual(day.page.departmentTickets.value.map(ticket => ticket.id), ['a1', 'b1', 'b2', 'c1', 'c2'])
assert.deepEqual(day.page.counts.value, { ALL: 4, PENDING: 2, 'IN PROGRESS': 0, COMPLETED: 2 })
assert.deepEqual(day.page.visibleOrders.value.map(order => order.orderId), ['order-a', 'order-c'])
assert.equal(day.page.showStartOrder.value, true)
assert.equal(day.page.packedText('order-b'), `Packed ${formatSheetDate('2026-12-02')}`)
assert.equal(day.page.packedText('order-c'), '')
assert.equal(day.page.packedText('order-a'), '')

day.route.query.status = 'ALL'
assert.equal(day.page.showStartOrder.value, false)
day.route.query.status = 'COMPLETED'
assert.equal(day.page.showStartOrder.value, false)
assert.deepEqual(day.page.visibleOrders.value.map(order => order.orderId), ['order-c', 'order-b'])

day.store.dayDate = '2026-12-01'
assert.deepEqual(day.page.departmentTickets.value.map(ticket => ticket.id), ['a1', 'b1', 'b2'], 'rows of another day are ignored')
assert.equal(day.page.listLoading.value, true, 'a day that is not loaded yet keeps the list loading')
day.store.dayDate = '2026-12-02'
assert.equal(day.page.listLoading.value, false)
day.store.dayError = 'day failed'
assert.equal(day.page.listError.value, 'day failed')
day.store.dayDate = '2026-12-01'
assert.equal(day.page.listError.value, null, 'an error from another day is ignored')
day.store.dayDate = '2026-12-02'
day.store.dayError = null
day.store.dayLoading = true
assert.equal(day.page.listLoading.value, true)
day.store.dayLoading = false
day.store.error = 'department failed'
assert.equal(day.page.listError.value, 'department failed')
day.store.error = null

day.calls.length = 0
day.route.query.date = '2026-12-05'
await nextTick()
assert.deepEqual(day.calls.map(call => call.join(':')), ['day:Packaging:2026-12-05:false'])
day.calls.length = 0
delete day.route.query.date
await nextTick()
assert.deepEqual(day.calls.map(call => call.join(':')), ['clear'])
assert.equal(day.page.dayDate.value, null)

day.page.changeDay('2026-12-07')
assert.deepEqual(day.replaced.at(-1), { query: { status: 'COMPLETED', date: '2026-12-07' } })
day.route.query.date = '2026-12-07'
day.page.changeDay(null)
assert.deepEqual(day.replaced.at(-1), { query: { status: 'COMPLETED' } })
day.scope.stop()

const all = harness({ status: 'ALL' })
all.store.tickets = [a1, b1]
all.store.dayDate = '2026-12-02'
all.store.dayTickets = [c1, c2]
assert.equal(all.page.dayDate.value, null)
assert.deepEqual(all.page.departmentTickets.value.map(ticket => ticket.id), ['a1', 'b1'], 'show-all never reads day rows')
assert.deepEqual(all.page.counts.value, { ALL: 2, PENDING: 1, 'IN PROGRESS': 0, COMPLETED: 1 })
assert.equal(all.page.showStartOrder.value, true)
assert.equal(all.page.packedText('order-b'), '')
assert.equal(all.page.listLoading.value, false)
assert.deepEqual(all.calls.map(call => call.join(':')), ['department:Packaging:false', 'clear'])
all.scope.stop()

const washing = harness({ date: '2026-12-02' }, 'washing')
assert.equal(washing.page.dayDate.value, null, 'other departments ignore date')
assert.equal(washing.calls.some(call => call[0] === 'day'), false)
washing.scope.stop()

const bad = harness({ date: '2026-02-30' })
assert.equal(bad.page.dayDate.value, null, 'an invalid date means show-all')
bad.scope.stop()

const switched = harness({ date: '2026-12-02' })
switched.calls.length = 0
switched.route.params.department = 'ironing'
await nextTick()
assert.equal(switched.page.dayDate.value, null)
assert.equal(switched.calls.some(call => call[0] === 'day'), false)
assert.equal(switched.calls.some(call => call[0] === 'clear'), true)
switched.scope.stop()

console.log('department-by-day.dry-test: OK')
