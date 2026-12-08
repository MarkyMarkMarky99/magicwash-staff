<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, onBeforeUnmount, ref, watch } from 'vue'
import type { ComponentPublicInstance } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import type { LocationQueryRaw } from 'vue-router'
import GenericTabs from '@/shared/components/GenericTabs.vue'
import ScrollRegion from '@/shared/components/ScrollRegion.vue'
import ListContainer from '@/shared/components/ListContainer.vue'
import QrScannerOverlay from '@/shared/components/QrScannerOverlay.vue'
import SquareImageCard from '@/shared/components/SquareImageCard.vue'
import StickerFab from '@/shared/components/StickerFab.vue'
import CloseButton from '@/shared/components/CloseButton.vue'
import AdvanceConfirmDialog from '../components/AdvanceConfirmDialog.vue'
import CompletionRing from '@/shared/components/CompletionRing.vue'
import DateTabs from '@/shared/components/DateTabs.vue'
import ScanNotice from '../components/ScanNotice.vue'
import ScanResultCard from '../components/ScanResultCard.vue'
import TicketStatusIcon, { type TicketTapState } from '../components/TicketStatusIcon.vue'
import TicketTaskChip from '../components/TicketTaskChip.vue'
import ListPageLayout from '@/shared/layouts/ListPageLayout.vue'
import ConfirmOverlay from '@/shared/layouts/ConfirmOverlay.vue'
import { useCan } from '@/data/auth/use-can'
import { useJobTicketStore } from '@/data/job-tickets/job-ticket.store'
import type { JobTicketDto } from '@/data/job-tickets/job-ticket.service'
import { useCustomerStore } from '@/data/customers/customer.store'
import { useItemsStore } from '@/data/items/items.store'
import { currentActor } from '@/shared/config/actor'
import { usesDepartmentRouteSync } from '@shared/job-tickets/department-work'
import { ApiError } from '@/shared/api/api-client'
import { feedback, primeFeedbackAudio } from '@/shared/utils/scan-feedback'
import { formatSheetDate, getSheetDateCalendar, todaySheetDate } from '@/shared/utils/sheet-date'
import { AUTO_SUBMIT_IDLE_MS, advanceSummary, autoSubmitDecision, countDayStatuses, countDepartmentStatuses, filterAlreadyAdvanced, filterTickets, filterTicketsForDay, groupDepartmentOrders, mergeReturnedBatch, mergeTicketsById, nextAdvanceBatch, packedDate, presentGunScan, readDay, readSavedScanQueue, readDepartment, readGrouper, readStatusFilter, recordScan, resolveScanTag, restoreScanQueue, scanGarmentCount, sortDepartmentTickets, sortOrdersByScan, sortScannedFirst, statusFilters, statusForFilter, stepDayMonth, ticketSelectLabel, toggleTicketSelection } from '../department-work'
import type { AdvanceStatus, Department, Grouper, OrderInfo, ScanQueueEntry, TicketStatus } from '../department-work'
import { presentStartOrderResult, type ScanDisplay } from '../scan-result'
import { useScanNotice } from '../composables/useScanNotice'
import { useScannerGunInput } from '@/shared/composables/useScannerGunInput'
import { failureMessage, failureNotice } from '../stock-take-pause'
import { ALL_TYPES, buildTypeChips, filterByType, indexItems, readTypeFilter, ticketItemLabel } from '../ticket-item-type'

const route = useRoute()
const router = useRouter()
const ticketStore = useJobTicketStore()
const customerStore = useCustomerStore()
const itemsStore = useItemsStore()
const can = useCan()
const completeOrderId = ref<string | null>(null)
const department = computed(() => readDepartment(route.params.department))
const activeFilter = computed(() => readStatusFilter(route.query.status))
const isLogistics = computed(() => department.value?.code === 'Logistics')
const showCompleteOrder = computed(() => can('POST', '/job-tickets/complete-orders') && activeFilter.value === 'IN PROGRESS')
const showCustomers = computed(() => can('GET', '/customers'))
const isPackaging = computed(() => department.value?.code === 'Packaging')
const dayDate = computed(() => isPackaging.value ? readDay(route.query.date) : null)
const dayCalendar = computed(() => getSheetDateCalendar(dayDate.value))
const showStartOrder = computed(() => !isLogistics.value && (dayDate.value ? activeFilter.value === 'PENDING' : activeFilter.value === 'ALL' || activeFilter.value === 'PENDING'))
const fromStatus = computed(() => isLogistics.value ? null : statusForFilter(activeFilter.value))
const grouper = computed(() => isLogistics.value ? 'order' : readGrouper(route.query.group))
const scannerOpen = computed(() => department.value !== null && fromStatus.value !== null && route.query.scan === '1')
const expandedOrderId = ref<string | null>(null)
const scanResult = ref<ScanDisplay | null>(null)
const { notice: pageNotice, seq: noticeSeq, show: showPageNotice, dismiss: dismissPageNotice } = useScanNotice()
const syncingOrderIds = ref(new Set<string>())
const tapStates = ref(new Map<string, TicketTapState>())
const tapTimers = new Map<string, ReturnType<typeof setTimeout>>()
const scannedTicketIds = ref<string[]>([])
const itemList = ref<ComponentPublicInstance | null>(null)
const orderList = ref<ComponentPublicInstance | null>(null)
const pendingQueue = ref<ScanQueueEntry[]>([])
const inFlightBatch = ref<ScanQueueEntry[]>([])
const sending = computed(() => inFlightBatch.value.length > 0)
const inFlightOrderIds = computed(() => new Set(inFlightBatch.value.map(entry => entry.orderId)))
const selectedTicketIds = computed(() => new Set(pendingQueue.value.filter(entry => entry.source).map(entry => entry.ticketId)))
const confirmIntent = ref<'action' | 'scanner' | null>(null)
const eligiblePending = computed(() => pendingQueue.value.filter(entry => !syncingOrderIds.value.has(entry.orderId)))
const confirmDisabled = computed(() => sending.value || !pendingQueue.value.length || eligiblePending.value.length !== pendingQueue.value.length)
const queueStatus = computed(() => `${pendingQueue.value.length} pending${sending.value ? ` · Sending ${inFlightBatch.value.length}` : ''}`)
const UNCERTAIN_ADVANCE_REFRESH_MS = 5_000
let idleTimer: ReturnType<typeof setTimeout> | undefined
let retryAfterIdle = false
let restoredQueueKey = ''
let pushedScanner = false
let replacingLeave = false
const pageActive = ref(true)
let loadedDepartment: string | undefined

useScannerGunInput(value => handleScan(value, 'gun'), () => pageActive.value && !!department.value && !!fromStatus.value && !scannerOpen.value
  && confirmIntent.value === null && completeOrderId.value === null)

const filterLabels = { ALL: 'All', PENDING: 'Pending', 'IN PROGRESS': 'In Progress', COMPLETED: 'Completed' } as const
const dayRows = computed(() => dayDate.value && ticketStore.dayDate === dayDate.value ? ticketStore.dayTickets : [])
const departmentTickets = computed(() => filterTickets(dayDate.value ? mergeTicketsById(ticketStore.tickets, dayRows.value) : ticketStore.tickets, 'ALL', department.value?.code))
const dayPending = computed(() => !!dayDate.value && (ticketStore.dayDate !== dayDate.value || ticketStore.dayLoading))
const listLoading = computed(() => ticketStore.loading || dayPending.value)
const listError = computed(() => ticketStore.error ?? (dayDate.value && ticketStore.dayDate === dayDate.value ? ticketStore.dayError : null))
const counts = computed(() => dayDate.value ? countDayStatuses(departmentTickets.value, dayDate.value) : countDepartmentStatuses(departmentTickets.value))
const tabs = computed(() => statusFilters.map(key => ({ key, label: filterLabels[key], count: counts.value[key] })))

const orderInfo = computed(() => {
  const customers = new Map((showCustomers.value ? customerStore.customers : []).map(customer => [customer.customerId, customer]))
  const info = new Map<string, OrderInfo>()
  for (const ticket of departmentTickets.value) {
    if (info.has(ticket.orderId)) continue
    const customerId = ticket.customerId
    info.set(ticket.orderId, {
      dueDate: ticket.dueDate ?? null,
      customerId,
      customerName: (customerId && customers.get(customerId)?.customerName) || (showCustomers.value ? customerId : null) || ticket.orderId,
      customerIndex: (customerId && customers.get(customerId)?.customerIndex) || null,
    })
  }
  return info
})
const statusTickets = computed(() => sortDepartmentTickets(dayDate.value ? filterTicketsForDay(departmentTickets.value, activeFilter.value, dayDate.value) : filterTickets(departmentTickets.value, activeFilter.value, department.value?.code), orderInfo.value))
const catalog = computed(() => indexItems(itemsStore.items))
const typeChips = computed(() => buildTypeChips(statusTickets.value, catalog.value))
const showTypeChips = computed(() => grouper.value === 'item' && !isLogistics.value && itemsStore.items.length > 0 && typeChips.value.length > 1)
const activeType = computed(() => showTypeChips.value ? readTypeFilter(route.query.type, typeChips.value) : ALL_TYPES)
const baseTickets = computed(() => filterByType(statusTickets.value, activeType.value, catalog.value))
const scanOrder = computed(() => scannedTicketIds.value.filter(id => selectedTicketIds.value.has(id)))
const visibleTickets = computed(() => sortScannedFirst(baseTickets.value, scanOrder.value))
const visibleOrders = computed(() => sortOrdersByScan(groupDepartmentOrders(baseTickets.value, orderInfo.value), scanOrder.value))
const allOrders = computed(() => new Map(groupDepartmentOrders(departmentTickets.value, orderInfo.value).map(order => [order.orderId, order])))
const completeOrderJobs = computed(() => (allOrders.value.get(completeOrderId.value ?? '')?.tickets ?? [])
  .filter(ticket => ticket.status === 'Pending' || ticket.status === 'In Progress'))

function syncDay(forceReload: boolean): Promise<boolean> | undefined {
  const code = department.value?.code
  if (code && dayDate.value) return pageActive.value ? ticketStore.loadDay(code, dayDate.value, forceReload) : undefined
  ticketStore.clearDay()
}

function ensureItems(code: Department | undefined): void {
  if (code && code !== 'Logistics' && !itemsStore.items.length && !itemsStore.loading) void itemsStore.load()
}

async function reload(forceReload = true): Promise<void> {
  const code = department.value?.code
  if (code && pageActive.value) {
    loadedDepartment = code
    await Promise.all([ticketStore.loadDepartment(code, forceReload), syncDay(forceReload)])
  }
}

watch(() => department.value?.code, code => {
  expandedOrderId.value = null
  completeOrderId.value = null
  scanResult.value = null
  dismissPageNotice()
  clearTapStates()
  if (code) void reload(false)
  ensureItems(code)
}, { immediate: true })

watch(dayDate, () => { if (department.value) void syncDay(false) })

function packedText(orderId: string): string {
  const date = dayDate.value ? packedDate(allOrders.value.get(orderId)?.tickets ?? []) : null
  return date ? `Packed ${formatSheetDate(date)}` : ''
}

function changeDay(value: string | null): void {
  expandedOrderId.value = null
  completeOrderId.value = null
  const query: LocationQueryRaw = { ...route.query }
  if (value) query.date = value
  else delete query.date
  void router.replace({ query })
}

function changeFilter(value: string): void {
  if (!statusFilters.includes(value as typeof statusFilters[number])) return
  expandedOrderId.value = null
  completeOrderId.value = null
  const query: LocationQueryRaw = { ...route.query }
  if (value === 'ALL') delete query.status
  else query.status = value
  void router.replace({ query })
}

function openOrder(orderId: string): void {
  if (isLogistics.value) {
    void router.push({ name: 'logistics-order-bags', params: { department: 'logistics', orderId } })
    return
  }
  if (isPackaging.value) {
    void router.push({ name: 'packaging-order-bags', params: { department: 'packaging', orderId } })
    return
  }
  expandedOrderId.value = expandedOrderId.value === orderId ? null : orderId
}

function changeType(value: string): void {
  const query: LocationQueryRaw = { ...route.query }
  if (value === ALL_TYPES) delete query.type
  else query.type = value
  void router.replace({ query })
}

function changeGrouper(value: Grouper): void {
  expandedOrderId.value = null
  const query: LocationQueryRaw = { ...route.query }
  if (value === 'order') delete query.group
  else query.group = value
  void router.replace({ query })
}

function openScanner(): void {
  if (!department.value || !fromStatus.value || scannerOpen.value) return
  void primeFeedbackAudio()
  scanResult.value = null
  void router.push({ query: { ...route.query, scan: '1' } }).then(() => {
    pushedScanner = scannerOpen.value
  })
}

function closeScanner(confirmed = false): void {
  if (!scannerOpen.value) return
  if (!confirmed && !sending.value && pendingQueue.value.length) {
    confirmIntent.value = 'scanner'
    return
  }
  scanResult.value = null
  if (pushedScanner) {
    pushedScanner = false
    router.back()
    return
  }
  const query: LocationQueryRaw = { ...route.query }
  delete query.scan
  void router.replace({ query })
}

function moveToTop(ticketId: string): void {
  scannedTicketIds.value = recordScan(scannedTicketIds.value, ticketId)
  void nextTick(() => {
    let scroller = (grouper.value === 'item' ? itemList : orderList).value?.$el?.parentElement
    while (scroller && getComputedStyle(scroller).overflowY !== 'auto') scroller = scroller.parentElement
    scroller?.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  })
}

function setTapState(ticketId: string, state: TicketTapState | null): void {
  const timer = tapTimers.get(ticketId)
  if (timer) clearTimeout(timer)
  tapTimers.delete(ticketId)
  const next = new Map(tapStates.value)
  if (state) next.set(ticketId, state)
  else next.delete(ticketId)
  tapStates.value = next
  if (state === 'failed') tapTimers.set(ticketId, setTimeout(() => setTapState(ticketId, null), 2000))
}

function clearTapStates(): void {
  for (const timer of tapTimers.values()) clearTimeout(timer)
  tapTimers.clear()
  tapStates.value = new Map()
}

function queueKey(code: string, status: AdvanceStatus): string {
  return `department-work:scan-queue:${code}:${status}`
}

function persistQueue(): void {
  if (!restoredQueueKey) return
  try {
    const unsent = pendingQueue.value
    const sent = inFlightBatch.value
    if (unsent.length || sent.length) localStorage.setItem(restoredQueueKey, JSON.stringify({ version: 2, unsent, sent }))
    else localStorage.removeItem(restoredQueueKey)
  } catch { /* storage unavailable */ }
}

function setPendingQueue(queue: ScanQueueEntry[]): void {
  pendingQueue.value = queue
  const pendingIds = new Set(queue.map(entry => entry.ticketId))
  scannedTicketIds.value = scannedTicketIds.value.filter(id => pendingIds.has(id))
  persistQueue()
}

function clearSelection(): void {
  setPendingQueue(pendingQueue.value.filter(entry => !entry.source))
  if (!pendingQueue.value.length) clearTimeout(idleTimer)
}

function scheduleAutoSubmit(): void {
  clearTimeout(idleTimer)
  if (!pageActive.value || !restoredQueueKey || !eligiblePending.value.length) return
  const scannedCount = retryAfterIdle ? 0 : pendingQueue.value.filter(entry => entry.source !== 'selection').length
  const decision = autoSubmitDecision(pendingQueue.value.length, scannedCount, sending.value)
  if (decision === 'flush') void sendPending()
  else if (decision === 'idle') {
    idleTimer = setTimeout(() => {
      if (autoSubmitDecision(eligiblePending.value.length, 0, sending.value, true) === 'flush') void sendPending()
    }, AUTO_SUBMIT_IDLE_MS)
  }
}

watch([() => department.value?.code, fromStatus, listLoading, listError, pageActive], async ([code, status, loading, error, active], previous) => {
  if (!active) return
  const key = code && status ? queueKey(code, status) : ''
  if (key === restoredQueueKey) {
    if (!previous[4]) scheduleAutoSubmit()
    return
  }
  clearTimeout(idleTimer)
  retryAfterIdle = false
  restoredQueueKey = ''
  pendingQueue.value = []
  scannedTicketIds.value = []
  confirmIntent.value = null
  if (!key || !code || !status || loading || error) return
  restoredQueueKey = key
  let savedValue: unknown
  try { savedValue = JSON.parse(localStorage.getItem(key) ?? 'null') }
  catch { savedValue = null }
  const saved = readSavedScanQueue(savedValue, status)
  inFlightBatch.value = saved.sent
  setPendingQueue(saved.sent.length ? saved.unsent : restoreScanQueue(saved.unsent, departmentTickets.value, status, code))
  if (saved.sent.length) {
    const returned = await reconcileBatch(saved.sent, code, status, true, Array.isArray(savedValue))
    if (returned === null) {
      restoredQueueKey = ''
      inFlightBatch.value = []
      return
    }
    inFlightBatch.value = []
    const currentUnsent = restoreScanQueue(pendingQueue.value, departmentTickets.value, status, code)
    setPendingQueue(mergeReturnedBatch(returned, currentUnsent))
  }
  scheduleAutoSubmit()
}, { immediate: true })

watch(syncingOrderIds, (current, previous) => {
  if ([...previous].some(id => !current.has(id))) scheduleAutoSubmit()
})

function toggleTicket(ticket: JobTicketDto): void {
  const observedStatus = fromStatus.value
  if (!observedStatus || !restoredQueueKey || tapStates.value.get(ticket.id) === 'saving') return
  const next = toggleTicketSelection(selectedTicketIds.value, ticket, observedStatus)
  if (next.has(ticket.id) === selectedTicketIds.value.has(ticket.id)) return
  if (next.has(ticket.id)) {
    if (!ticket.laundryItemId || pendingQueue.value.some(entry => entry.ticketId === ticket.id)) return
    const wasEmpty = !pendingQueue.value.length
    setPendingQueue([...pendingQueue.value, { ticketId: ticket.id, orderId: ticket.orderId, tag: ticket.laundryItemId, observedStatus, source: 'selection' }])
    if (wasEmpty) scheduleAutoSubmit()
  } else {
    setPendingQueue(pendingQueue.value.filter(entry => entry.ticketId !== ticket.id))
    if (!pendingQueue.value.length) clearTimeout(idleTimer)
  }
}

function handleScan(value: string, source?: 'gun'): void {
  const status = fromStatus.value
  const code = department.value?.code
  if (!status || !code || !restoredQueueKey) return
  const result = resolveScanTag(value, departmentTickets.value, status, [...pendingQueue.value, ...inFlightBatch.value], code)
  if (result.entry) {
    setPendingQueue([...pendingQueue.value, source ? { ...result.entry, source } : result.entry])
    retryAfterIdle = false
  }
  feedback(result.entry ? 'success' : 'failure')
  const tone = result.entry ? 'success' : source === 'gun' && result.message === 'Already queued' ? 'warning' : 'error'
  if (source === 'gun') {
    const ticket = result.ticket
    if (ticket && pendingQueue.value.some(entry => entry.ticketId === ticket.id && entry.source)) moveToTop(ticket.id)
    showPageNotice(presentGunScan(value, ticket, ticket && orderInfo.value.get(ticket.orderId), result.message, tone))
  } else {
    scanResult.value = { title: value, message: result.message, tone }
  }
  scheduleAutoSubmit()
}

function finishConfirm(): void {
  const intent = confirmIntent.value
  confirmIntent.value = null
  if (intent === 'scanner') closeScanner(true)
}

function discardConfirmed(): void {
  clearTimeout(idleTimer)
  setPendingQueue([])
  finishConfirm()
}

function sendConfirmed(): void {
  if (confirmDisabled.value) return
  finishConfirm()
  void sendPending(true)
}

async function reconcileBatch(
  batch: ScanQueueEntry[], code: Department, status: AdvanceStatus, restored = false, oldQueue = false,
): Promise<ScanQueueEntry[] | null> {
  showPageNotice({ title: 'Checking job updates', message: 'The result is uncertain. Checking the department shortly.', tone: 'warning' })
  if (!restored) await new Promise(resolve => setTimeout(resolve, UNCERTAIN_ADVANCE_REFRESH_MS))
  const routeSync = usesDepartmentRouteSync(code)
  if (!pageActive.value) return routeSync || oldQueue ? null : batch
  const [refreshed, dayRefreshed] = await Promise.all([
    ticketStore.loadDepartment(code, true, { background: true }).catch(() => false),
    routeSync ? syncDay(true)?.catch(() => false) : undefined,
  ])
  const refreshedTickets = mergeTicketsById(refreshed ? ticketStore.tickets : [], dayRefreshed ? dayRows.value : [])
  const remaining = routeSync || oldQueue ? filterAlreadyAdvanced(batch, refreshedTickets, status)
    : refreshed ? filterAlreadyAdvanced(batch, departmentTickets.value, status) : batch
  if (routeSync || oldQueue) {
    if (remaining.length) showPageNotice({ title: 'Job check finished',
      message: `Check and rescan ${scanGarmentCount(remaining)} garments`, tone: 'warning' })
    else showPageNotice({ title: 'Job check finished', message: `${batch.length} already updated`, tone: 'success' })
    return []
  }
  showPageNotice({
    title: refreshed ? 'Job check finished' : 'Could not check jobs',
    message: refreshed ? `${batch.length - remaining.length} already updated · ${remaining.length} returned to pending` : 'The batch was returned to pending.',
    tone: 'warning',
  })
  return remaining
}

async function sendPending(manual = false): Promise<void> {
  const code = department.value?.code
  const status = fromStatus.value
  if (!code || !status || !restoredQueueKey || !pageActive.value || sending.value || !eligiblePending.value.length) return
  clearTimeout(idleTimer)
  const batch = nextAdvanceBatch(eligiblePending.value, code)
  if (!batch.length) return
  const manualRemainder = manual && eligiblePending.value.length > batch.length
  const ids = new Set(batch.map(entry => entry.ticketId))
  inFlightBatch.value = batch
  setPendingQueue(pendingQueue.value.filter(entry => !ids.has(entry.ticketId)))
  if (!pendingQueue.value.length) confirmIntent.value = null
  for (const entry of batch) setTapState(entry.ticketId, 'saving')

  let returned: ScanQueueEntry[] | null = []
  retryAfterIdle = false
  try {
    const response = await ticketStore.advanceTickets({
      department: code, fromStatus: status,
      tickets: batch.map(({ ticketId, orderId, observedStatus }) => ({ ticketId, orderId, observedStatus })),
      scannedBy: currentActor(Array.isArray(route.query.by) ? route.query.by[0] : route.query.by),
    })
    if (response.kind === 'completed') {
      const failedIds = new Set([...response.blocked, ...response.skipped].map(entry => entry.ticketId))
      for (const entry of batch) setTapState(entry.ticketId, failedIds.has(entry.ticketId) ? 'failed' : null)
      showPageNotice({ title: 'Jobs updated', message: advanceSummary(response, status), tone: failedIds.size || response.scoreFailed > 0 ? 'warning' : 'success' })
    } else if (response.certainty === 'unknown') {
      returned = await reconcileBatch(batch, code, status)
    } else {
      returned = batch
      showPageNotice({ title: 'Could not save', message: 'The batch was returned to pending.', tone: 'error' })
    }
  } catch (error) {
    const routeSync = usesDepartmentRouteSync(code)
    const rejected = error instanceof ApiError && error.status >= 400 && error.status < 500
      && error.status !== 408 && error.status !== 429
    if (routeSync ? !rejected : error instanceof ApiError && (error.status === 429 || error.status === 408 || error.status >= 500)) {
      returned = await reconcileBatch(batch, code, status)
    } else {
      returned = batch
      showPageNotice({ ...failureNotice(error, error instanceof ApiError ? 'Could not save' : 'Connection failed', 'The batch was returned to pending.'), tone: 'error' })
    }
  } finally {
    if (returned === null) restoredQueueKey = ''
    const returnedIds = new Set(returned?.map(entry => entry.ticketId))
    for (const entry of batch) {
      if (tapStates.value.get(entry.ticketId) === 'saving') setTapState(entry.ticketId, returnedIds.has(entry.ticketId) ? 'failed' : null)
    }
    inFlightBatch.value = []
    if (returned?.length) {
      retryAfterIdle = true
      setPendingQueue(mergeReturnedBatch(returned, pendingQueue.value))
    } else {
      persistQueue()
    }
    if (manualRemainder && returned && !returned.length) void sendPending(true)
    else scheduleAutoSubmit()
  }
}

async function startOrder(orderId: string): Promise<void> {
  if (syncingOrderIds.value.has(orderId) || inFlightOrderIds.value.has(orderId)) return
  const departmentCode = department.value?.code
  if (!departmentCode) return
  const tickets = allOrders.value.get(orderId)?.tickets ?? []
  if (!tickets.some(ticket => ticket.status === 'Pending')) return
  syncingOrderIds.value = new Set([...syncingOrderIds.value, orderId])
  dismissPageNotice()
  const pendingIds = tickets.filter(ticket => ticket.status === 'Pending').map(ticket => ticket.id)
  for (const ticketId of pendingIds) setTapState(ticketId, 'saving')
  try {
    const response = await ticketStore.startOrder({
      orderId,
      department: departmentCode,
      scannedBy: currentActor(Array.isArray(route.query.by) ? route.query.by[0] : route.query.by),
    })
    if (department.value?.code !== departmentCode) return
    for (const ticketId of pendingIds) setTapState(ticketId, null)
    if (response.kind === 'completed' && fromStatus.value === 'Pending') {
      const advancedIds = new Set(response.advanced.map(ticket => ticket.ticketId))
      setPendingQueue(pendingQueue.value.filter(entry => !advancedIds.has(entry.ticketId)))
    }
    const failedIds = response.kind === 'write_failed' ? pendingIds : response.blocked.map(ticket => ticket.ticketId)
    for (const ticketId of failedIds) setTapState(ticketId, 'failed')
    showPageNotice({ title: orderId, ...presentStartOrderResult(response) })
  } catch (error) {
    if (department.value?.code !== departmentCode) return
    for (const ticketId of pendingIds) setTapState(ticketId, 'failed')
    showPageNotice({ title: orderId, message: failureMessage(error, 'Connection failed. Try again'), tone: 'error' })
  } finally {
    for (const ticketId of pendingIds) {
      if (tapStates.value.get(ticketId) === 'saving') setTapState(ticketId, null)
    }
    const next = new Set(syncingOrderIds.value)
    next.delete(orderId)
    syncingOrderIds.value = next
  }
}

async function completeOrder(): Promise<void> {
  const orderId = completeOrderId.value
  const departmentCode = department.value?.code
  if (!orderId || !departmentCode || !showCompleteOrder.value || sending.value || syncingOrderIds.value.has(orderId)) return
  const openIds = completeOrderJobs.value.map(ticket => ticket.id)
  if (!openIds.length) return
  completeOrderId.value = null
  syncingOrderIds.value = new Set([...syncingOrderIds.value, orderId])
  dismissPageNotice()
  for (const ticketId of openIds) setTapState(ticketId, 'saving')
  try {
    const response = await ticketStore.completeOrder({ orderId, department: departmentCode })
    if (department.value?.code !== departmentCode) return
    for (const ticketId of openIds) setTapState(ticketId, response.kind === 'completed' ? null : 'failed')
    if (response.kind === 'completed') {
      const completedIds = new Set(response.completed.map(ticket => ticket.ticketId))
      setPendingQueue(pendingQueue.value.filter(entry => !completedIds.has(entry.ticketId)))
      showPageNotice({ title: orderId, message: `${response.completed.length} completed · No score given`, tone: 'success' })
    } else {
      showPageNotice({ title: orderId, message: response.certainty === 'unknown'
        ? 'Could not save. Check the order before trying again' : 'Could not save. Try again', tone: 'error' })
      if (response.certainty === 'unknown') await reload()
    }
  } catch (error) {
    if (department.value?.code !== departmentCode) return
    for (const ticketId of openIds) setTapState(ticketId, 'failed')
    showPageNotice({ title: orderId, message: failureMessage(error, 'Connection failed. Check the order before trying again'), tone: 'error' })
    await reload()
  } finally {
    for (const ticketId of openIds) {
      if (tapStates.value.get(ticketId) === 'saving') setTapState(ticketId, null)
    }
    const next = new Set(syncingOrderIds.value)
    next.delete(orderId)
    syncingOrderIds.value = next
  }
}

function statusShare(tickets: readonly JobTicketDto[], status: TicketStatus): number {
  return tickets.length === 0 ? 0 : Math.round(100 * statusCount(tickets, status) / tickets.length)
}

function statusCount(tickets: readonly JobTicketDto[], status: TicketStatus): number {
  return tickets.filter(ticket => ticket.status === status).length
}

watch(scannerOpen, open => {
  if (!open) {
    pushedScanner = false
    scanResult.value = null
    if (confirmIntent.value === 'scanner') confirmIntent.value = null
  }
})

watch(activeFilter, () => { completeOrderId.value = null })

onBeforeRouteUpdate(to => {
  if (sending.value && (readDepartment(to.params.department)?.code !== department.value?.code
    || readStatusFilter(to.query.status) !== activeFilter.value)) return false
})

let firstActivation = true
onActivated(() => {
  pageActive.value = true
  const code = department.value?.code
  ensureItems(code)
  if (code && code !== loadedDepartment) void reload(false)
  else if (code) {
    ticketStore.activateDepartment(code)
    if (!firstActivation) void syncDay(true)
  }
  firstActivation = false
})
onDeactivated(() => {
  pageActive.value = false
  clearTimeout(idleTimer)
  completeOrderId.value = null
  confirmIntent.value = null
  ticketStore.releaseDepartment()
})

onBeforeUnmount(() => {
  pageActive.value = false
  clearTimeout(idleTimer)
  ticketStore.releaseDepartment()
  ticketStore.clearDay()
  dismissPageNotice()
  clearTapStates()
})

onBeforeRouteLeave(to => {
  if (sending.value) return false
  if (!scannerOpen.value || replacingLeave) return
  replacingLeave = true
  pushedScanner = false
  void router.replace(to).finally(() => { replacingLeave = false })
  return false
})
</script>

<template>
  <ListPageLayout>
    <template v-if="department" #filters>
      <div v-if="dayDate && dayCalendar" class="bg-primary text-on-primary">
        <DateTabs :year="dayCalendar.year" :month="dayCalendar.month - 1" :selected-date="dayDate" @date-select="changeDay" @prev-month="changeDay(stepDayMonth(dayDate, -1))" @next-month="changeDay(stepDayMonth(dayDate, 1))" />
      </div>
      <GenericTabs :tabs="tabs" :active-key="activeFilter" @select="changeFilter" />
      <ScrollRegion v-if="showTypeChips" axis="x" sizing="auto" class="flex items-center gap-2 border-b border-outline-variant/20 bg-surface px-4 py-2" role="group" aria-label="Item type">
        <button v-for="chip in typeChips" :key="chip.key" type="button" class="flex flex-none items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 font-label text-[11px] font-semibold focus-visible:outline-2 focus-visible:outline-lime" :class="chip.key === activeType ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface-variant'" :aria-pressed="chip.key === activeType" @click="changeType(chip.key)">
          {{ chip.label }}<span class="text-[10px] font-bold opacity-70">{{ chip.count }}</span>
        </button>
      </ScrollRegion>
    </template>

    <div v-if="department && ticketStore.truncated" role="alert" class="flex-none border-b border-warning bg-warning-container px-4 py-2 font-body text-sm text-on-warning-container">
      List incomplete: showing up to 10,000 jobs
    </div>

    <ListContainer :refresh="reload"
      v-if="department"
      :title="department.label" icon="assignment"
      :count="grouper === 'order' ? visibleOrders.length : visibleTickets.length"
      :count-label="grouper === 'order' ? 'orders' : 'items'"
      :loading="listLoading" :error="listError"
      :empty="!listLoading && !listError && visibleTickets.length === 0"
      :empty-text="dayDate ? 'No jobs on this day' : 'No jobs with this status'" :skeleton-rows="5"
    >
      <template v-if="!isLogistics" #actions>
        <span v-if="fromStatus && (pendingQueue.length || sending)" role="status" class="font-label text-xs text-on-surface-variant">{{ queueStatus }}</span>
        <div class="flex rounded-full bg-surface-container p-0.5 font-label text-[10px]">
          <button type="button" class="flex items-center gap-1 rounded-full px-2 py-1 focus-visible:outline-2 focus-visible:outline-lime" :class="grouper === 'item' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'" :aria-pressed="grouper === 'item'" aria-label="By item" @click="changeGrouper('item')"><span class="material-symbols-outlined text-[16px]" aria-hidden="true">grid_view</span></button>
          <button type="button" class="flex items-center gap-1 rounded-full px-2 py-1 focus-visible:outline-2 focus-visible:outline-lime" :class="grouper === 'order' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'" :aria-pressed="grouper === 'order'" aria-label="By order" @click="changeGrouper('order')"><span class="material-symbols-outlined text-[16px]" aria-hidden="true">view_agenda</span></button>
        </div>
        <div v-if="isPackaging" class="flex rounded-full bg-surface-container p-0.5 font-label text-[10px]">
          <button type="button" class="flex items-center gap-1 rounded-full px-2 py-1 focus-visible:outline-2 focus-visible:outline-lime" :class="dayDate ? 'bg-primary text-on-primary' : 'text-on-surface-variant'" :aria-pressed="!!dayDate" aria-label="By day" @click="changeDay(dayDate ? null : todaySheetDate())"><span class="material-symbols-outlined text-[16px]" aria-hidden="true">calendar_month</span></button>
        </div>
      </template>
      <template #error>
        <div class="px-4 py-6 text-center">
          <p role="alert" class="text-sm text-error">{{ listError }}</p>
          <button type="button" class="mt-3 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime" @click="reload()">Try again</button>
        </div>
      </template>

      <TransitionGroup v-if="grouper === 'item'" ref="itemList" tag="div" name="scan-move" class="grid grid-cols-3 gap-[2px]">
        <button v-for="ticket in visibleTickets" :key="ticket.id" type="button" class="relative min-w-0 rounded-[3px] focus-visible:outline-2 focus-visible:outline-lime" :aria-pressed="selectedTicketIds.has(ticket.id)" :aria-label="ticketSelectLabel(ticket)" @click="toggleTicket(ticket)">
          <SquareImageCard :image-url="ticket.photoEvidenceUrl" tile>
            <template #badge><TicketStatusIcon :status="ticket.status" :state="tapStates.get(ticket.id)" /></template>
          </SquareImageCard>
          <TicketTaskChip :label="ticketItemLabel(ticket, catalog)" />
          <span v-if="selectedTicketIds.has(ticket.id)" class="pointer-events-none absolute inset-0 rounded-[3px] ring-4 ring-inset ring-lime" aria-hidden="true" /><span v-if="selectedTicketIds.has(ticket.id)" class="material-symbols-outlined absolute right-1 top-1 rounded-full bg-lime p-1 text-[18px] text-primary" aria-hidden="true">check</span>
        </button>
      </TransitionGroup>

      <TransitionGroup v-else ref="orderList" tag="div" name="scan-move">
      <div v-for="order in visibleOrders" :key="order.orderId" class="bg-surface px-4 py-2">
        <div class="relative rounded-2xl border border-outline-variant/30 bg-surface-container-low">
          <button
            type="button"
            class="w-full rounded-2xl p-4 text-left focus-visible:outline-2 focus-visible:outline-lime"
            :aria-expanded="isLogistics || isPackaging ? undefined : expandedOrderId === order.orderId"
            @click="openOrder(order.orderId)"
          >
            <span class="flex items-start justify-between gap-2 pr-11">
              <span class="min-w-0">
                <strong class="block truncate font-headline text-sm text-primary">{{ order.customerName }}</strong>
                <span class="block truncate font-label text-xs text-on-surface-variant">{{ order.orderId }} · Due {{ formatSheetDate(order.dueDate) }}</span>
                <span v-if="packedText(order.orderId)" class="block truncate font-label text-xs text-on-surface-variant">{{ packedText(order.orderId) }}</span>
              </span>
            </span>
            <span class="mt-4 grid grid-cols-[164px_minmax(0,1fr)] items-center gap-4">
              <CompletionRing :percentage="allOrders.get(order.orderId)?.percentage ?? 0" :completed="statusCount(allOrders.get(order.orderId)?.tickets ?? [], 'Completed')" :total="allOrders.get(order.orderId)?.tickets.length ?? 0" :label="order.customerIndex ?? '-'" />
              <span class="flex min-w-0 flex-col gap-1.5">
                <span class="relative flex h-[50px] items-center gap-3 overflow-hidden rounded-2xl pl-2 pr-3 bg-warning-container"><span class="absolute inset-y-0 left-0 bg-warning/15" :style="{ width: `${statusShare(allOrders.get(order.orderId)?.tickets ?? [], 'Pending')}%` }" /><span class="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-warning/25 text-on-surface"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">schedule</span></span><span class="relative flex min-w-0 flex-col justify-center"><span class="truncate font-label text-[12px] font-medium leading-4 text-on-surface/70">Pending</span><strong class="font-headline text-[22px] font-semibold leading-6 text-on-surface">{{ statusCount(allOrders.get(order.orderId)?.tickets ?? [], 'Pending') }}</strong></span></span>
                <span class="relative flex h-[50px] items-center gap-3 overflow-hidden rounded-2xl pl-2 pr-3 bg-secondary-container/40"><span class="absolute inset-y-0 left-0 bg-secondary/10" :style="{ width: `${statusShare(allOrders.get(order.orderId)?.tickets ?? [], 'In Progress')}%` }" /><span class="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary/25 text-on-surface"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">autorenew</span></span><span class="relative flex min-w-0 flex-col justify-center"><span class="truncate font-label text-[12px] font-medium leading-4 text-on-surface/70">In Progress</span><strong class="font-headline text-[22px] font-semibold leading-6 text-on-surface">{{ statusCount(allOrders.get(order.orderId)?.tickets ?? [], 'In Progress') }}</strong></span></span>
                <span class="relative flex h-[50px] items-center gap-3 overflow-hidden rounded-2xl pl-2 pr-3 bg-lime/20"><span class="absolute inset-y-0 left-0 bg-lime/25" :style="{ width: `${statusShare(allOrders.get(order.orderId)?.tickets ?? [], 'Completed')}%` }" /><span class="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-lime/60 text-on-surface"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">check_circle</span></span><span class="relative flex min-w-0 flex-col justify-center"><span class="truncate font-label text-[12px] font-medium leading-4 text-on-surface/70">Completed</span><strong class="font-headline text-[22px] font-semibold leading-6 text-on-surface">{{ statusCount(allOrders.get(order.orderId)?.tickets ?? [], 'Completed') }}</strong></span></span>
              </span>
            </span>
          </button>
          <button v-if="showStartOrder" type="button" class="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-xl bg-secondary/25 text-on-surface focus-visible:outline-2 focus-visible:outline-lime disabled:opacity-40" :aria-label="syncingOrderIds.has(order.orderId) ? 'Syncing' : 'Start all pending'" :disabled="syncingOrderIds.has(order.orderId) || inFlightOrderIds.has(order.orderId) || statusCount(allOrders.get(order.orderId)?.tickets ?? [], 'Pending') === 0" @click="startOrder(order.orderId)"><span v-if="syncingOrderIds.has(order.orderId)" class="material-symbols-outlined animate-spin text-[22px]" aria-hidden="true">sync</span><svg v-else viewBox="0 0 24 24" class="h-6 w-6" aria-hidden="true"><path d="M8.5 6v12l9.5-6z" fill="currentColor" stroke="currentColor" stroke-width="3.5" stroke-linejoin="round" /></svg></button>
          <button v-if="showCompleteOrder" type="button" class="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-xl bg-secondary/25 text-on-surface focus-visible:outline-2 focus-visible:outline-lime disabled:opacity-40" :aria-label="syncingOrderIds.has(order.orderId) ? 'Syncing' : 'Complete all open jobs'" :disabled="syncingOrderIds.has(order.orderId) || sending" @click.stop="completeOrderId = order.orderId"><span class="material-symbols-outlined text-[22px]" :class="syncingOrderIds.has(order.orderId) ? 'animate-spin' : ''" aria-hidden="true">{{ syncingOrderIds.has(order.orderId) ? 'sync' : 'check' }}</span></button>
          <TransitionGroup v-if="!isLogistics && expandedOrderId === order.orderId" tag="div" name="scan-move" class="grid grid-cols-3 gap-[2px] pb-4">
            <button v-for="ticket in order.tickets" :key="ticket.id" type="button" class="relative min-w-0 rounded-[3px] focus-visible:outline-2 focus-visible:outline-lime" :aria-pressed="selectedTicketIds.has(ticket.id)" :aria-label="ticketSelectLabel(ticket)" @click="toggleTicket(ticket)">
              <SquareImageCard :image-url="ticket.photoEvidenceUrl" tile>
                <template #badge><TicketStatusIcon :status="ticket.status" :state="tapStates.get(ticket.id)" /></template>
              </SquareImageCard>
              <TicketTaskChip :label="ticketItemLabel(ticket, catalog)" />
              <span v-if="selectedTicketIds.has(ticket.id)" class="pointer-events-none absolute inset-0 rounded-[3px] ring-4 ring-inset ring-lime" aria-hidden="true" /><span v-if="selectedTicketIds.has(ticket.id)" class="material-symbols-outlined absolute right-1 top-1 rounded-full bg-lime p-1 text-[18px] text-primary" aria-hidden="true">check</span>
            </button>
          </TransitionGroup>
        </div>
      </div>
      </TransitionGroup>
    </ListContainer>
    <ListContainer v-else title="Department not found" icon="error" count-label="orders" empty empty-text="Unknown department" />

    <CloseButton v-if="selectedTicketIds.size && fromStatus" class="absolute bottom-[max(2.25rem,env(safe-area-inset-bottom)+1rem)] right-28 z-10 bg-surface" label="Clear selection" @click="clearSelection" />
    <StickerFab v-if="department && fromStatus" class="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-5 z-10" :label="selectedTicketIds.size ? `${fromStatus === 'Pending' ? 'Start' : 'Complete'} ${selectedTicketIds.size}` : 'Scan'" :aria-label="selectedTicketIds.size ? 'Review selected jobs' : 'Scan tag'" :disabled="listLoading || !!listError" @click="selectedTicketIds.size ? confirmIntent = 'action' : openScanner()">
      <span class="material-symbols-outlined" style="font-size: 36px; font-variation-settings: 'wght' 600" aria-hidden="true">{{ selectedTicketIds.size ? 'check' : 'qr_code_scanner' }}</span>
    </StickerFab>

    <ScanNotice v-if="!scannerOpen" :notice="pageNotice" :seq="noticeSeq" @dismiss="dismissPageNotice" />

    <QrScannerOverlay :open="scannerOpen" :title="department?.label ?? ''" @close="closeScanner()" @scan="handleScan">
      <template #result>
        <p role="status" class="mb-2 font-label text-sm font-bold">{{ queueStatus }}</p>
        <ScanResultCard v-if="scanResult" :result="scanResult" />
        <div v-if="pageNotice" :key="noticeSeq" class="mt-2">
          <ScanResultCard :result="pageNotice" dismissible @dismiss="dismissPageNotice" />
        </div>
      </template>
    </QrScannerOverlay>
    <ConfirmOverlay :open="completeOrderId !== null" title="Complete all jobs?" :description="`Complete all ${completeOrderJobs.length} open jobs of order ${completeOrderId} in ${department?.label}? This skips the workflow and gives no score.`" cancel-label="Cancel" confirm-label="Complete" :confirm-disabled="!showCompleteOrder || !completeOrderJobs.length" @close="completeOrderId = null" @confirm="completeOrder" />
    <AdvanceConfirmDialog v-if="confirmIntent" title="Send job updates?" :message="`${pendingQueue.length} jobs are ready to ${fromStatus === 'Pending' ? 'start' : 'complete'}.`" :count="pendingQueue.length" :send-label="`Send ${pendingQueue.length}`" :show-cancel="true" :send-disabled="confirmDisabled" @send="sendConfirmed" @discard="discardConfirmed" @cancel="confirmIntent = null" />
  </ListPageLayout>
</template>

<style scoped>
.scan-move-move {
  transition: transform 300ms cubic-bezier(0.22, 1, 0.36, 1);
  position: relative;
  z-index: 1;
}
@media (prefers-reduced-motion: reduce) {
  .scan-move-move { transition: none; }
}
</style>
