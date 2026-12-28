import { readScanCode } from '@/shared/utils/scan-code'
import type { z } from 'zod'
import { isDepartmentWorkTicket, usesDepartmentRouteSync } from '@shared/job-tickets/department-work'
import { jobTicketDepartmentSchema, jobTicketStatusSchema } from '@contracts/job-tickets/job-ticket-api.schema'
import type { JobTicketDto } from '@/data/job-tickets/job-ticket.service'
import { addSheetDateDays, getSheetDateCalendar, normalizeSheetDate } from '@/shared/utils/sheet-date'
import { ticketMatchesDay } from '@shared/job-tickets/department-day'
import { normalizeGarmentTagId } from '@/shared/utils/garment-tag-id'
import type { JobTicketAdvanceResult } from '@/data/job-tickets/job-ticket.service'
import { blockedSummary, routeChangeSummary, presentScanPopup, type ScanDisplay, type ScanTone } from './scan-result'

export type Department = Extract<z.infer<typeof jobTicketDepartmentSchema>, 'Washing' | 'DryCleaning' | 'Ironing' | 'Folding' | 'Packaging' | 'Logistics'>
export type TicketStatus = z.infer<typeof jobTicketStatusSchema>
export type StatusFilter = 'ALL' | 'PENDING' | 'IN PROGRESS' | 'COMPLETED'
export type Grouper = 'item' | 'order'
export type AdvanceStatus = 'Pending' | 'In Progress'
export type ScanQueueEntry = { ticketId: string; orderId: string; tag: string; observedStatus: AdvanceStatus; source?: 'gun' | 'selection' }

export const AUTO_SUBMIT_SCAN_COUNT = 10
export const AUTO_SUBMIT_IDLE_MS = 15_000
export const ADVANCE_BATCH_LIMIT = 200

export function autoSubmitDecision(pendingCount: number, scannedCount: number, inFlight: boolean, idleElapsed = false): 'wait' | 'idle' | 'flush' {
  if (inFlight || pendingCount === 0) return 'wait'
  return idleElapsed || scannedCount >= AUTO_SUBMIT_SCAN_COUNT ? 'flush' : 'idle'
}

export function mergeReturnedBatch(batch: readonly ScanQueueEntry[], pending: readonly ScanQueueEntry[]): ScanQueueEntry[] {
  const entries = new Map<string, ScanQueueEntry>()
  for (const entry of [...batch, ...pending]) {
    if (!entries.has(entry.ticketId)) entries.set(entry.ticketId, entry)
  }
  return [...entries.values()]
}

export function filterAlreadyAdvanced(batch: readonly ScanQueueEntry[], tickets: readonly Pick<JobTicketDto, 'id' | 'status'>[], fromStatus: AdvanceStatus): ScanQueueEntry[] {
  const advancedIds = new Set(tickets.filter(ticket =>
    ticket.status === 'Completed' || (fromStatus === 'Pending' && ticket.status === 'In Progress'),
  ).map(ticket => ticket.id))
  return batch.filter(entry => !advancedIds.has(entry.ticketId))
}

export function statusForFilter(filter: StatusFilter): AdvanceStatus | null {
  return filter === 'PENDING' ? 'Pending' : filter === 'IN PROGRESS' ? 'In Progress' : null
}

export function toggleTicketSelection(selected: ReadonlySet<string>, ticket: JobTicketDto, status: AdvanceStatus | null): Set<string> {
  const next = new Set(selected)
  if (!status || !ticket.id || !ticket.laundryItemId || ticket.status !== status) return next
  if (next.has(ticket.id)) next.delete(ticket.id)
  else next.add(ticket.id)
  return next
}

export function taskLabel(ticket: Pick<JobTicketDto, 'taskCode'>): string | null {
  return ticket.taskCode?.trim() || null
}

export function ticketSelectLabel(ticket: JobTicketDto): string {
  const task = taskLabel(ticket)
  return `Select tag ${ticket.laundryItemId ?? 'missing'}${task ? `, task ${task}` : ''}; current status ${ticket.status}`
}

export function resolveScanTag(value: string, tickets: readonly JobTicketDto[], status: AdvanceStatus, queue: readonly Pick<ScanQueueEntry, 'ticketId'>[], department: Department): { entry?: ScanQueueEntry; ticket?: JobTicketDto; message: string } {
  const tag = normalizeGarmentTagId(readScanCode(value).id)
  const matching = tickets.filter(ticket => ticket.id && ticket.department === department && ticket.laundryItemId === tag)
  const queued = matching.find(ticket => queue.some(entry => entry.ticketId === ticket.id))
  if (queued) return { ticket: queued, message: 'Already queued' }
  let candidates = matching.filter(row => row.status === status)
  const pendingFallback = !candidates.length && status === 'In Progress' && usesDepartmentRouteSync(department)
  if (pendingFallback) candidates = matching.filter(row => row.status === 'Pending')
  if (candidates.length > 1) return { ticket: candidates[0], message: `${candidates.length} tasks for this tag (${candidates.map(row => taskLabel(row) ?? 'no task').join(', ')}). ${pendingFallback ? 'Start them from the Pending tab' : 'Select them from the list'}` }
  const ticket = candidates[0]
  if (!ticket) {
    const completedOnly = matching.length && matching.every(row => row.status === 'Completed')
    return { ticket: matching[0], message: completedOnly ? 'Already completed' : matching.length ? 'Not in this tab' : 'No job for this tag' }
  }
  return { entry: { ticketId: ticket.id, orderId: ticket.orderId, tag: tag!, observedStatus: pendingFallback ? 'Pending' : status }, ticket, message: 'Queued' }
}

export function presentGunScan(value: string, ticket: JobTicketDto | undefined, customer: Pick<OrderInfo, 'customerName' | 'customerIndex'> | undefined, message: string, tone: ScanTone): ScanDisplay {
  if (!ticket) return presentScanPopup({ title: value, message, tone, matched: false })
  return presentScanPopup({ title: value, message, tone, matched: true, customerName: customer?.customerName, customerIndex: customer?.customerIndex, photoUrl: ticket.photoEvidenceUrl })
}

export function recordScan(recent: readonly string[], ticketId: string): string[] {
  return [...recent.filter(id => id !== ticketId), ticketId]
}

export function sortScannedFirst<T extends { id: string }>(tickets: readonly T[], recent: readonly string[]): T[] {
  const rank = new Map(recent.map((id, index) => [id, index]))
  return [
    ...tickets.filter(ticket => rank.has(ticket.id)).sort((left, right) => rank.get(right.id)! - rank.get(left.id)!),
    ...tickets.filter(ticket => !rank.has(ticket.id)),
  ]
}

export function restoreScanQueue(value: unknown, tickets: readonly JobTicketDto[], status: AdvanceStatus, department: Department): ScanQueueEntry[] {
  const valid = new Map(tickets.filter(ticket => ticket.id && ticket.department === department
    && (ticket.status === status || (status === 'In Progress' && ticket.status === 'Pending' && usesDepartmentRouteSync(department))))
    .map(ticket => [ticket.id, ticket]))
  return parseQueueEntries(value, status).filter(entry => {
    const ticket = valid.get(entry.ticketId)
    return ticket?.orderId === entry.orderId && ticket.laundryItemId === entry.tag
  })
}

function parseQueueEntries(value: unknown, status: AdvanceStatus): ScanQueueEntry[] {
  if (!Array.isArray(value)) return []
  const entries = new Map<string, ScanQueueEntry>()
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || typeof entry.ticketId !== 'string' || !entry.ticketId
      || typeof entry.orderId !== 'string' || !entry.orderId || typeof entry.tag !== 'string' || !entry.tag
      || entries.has(entry.ticketId)) continue
    const { ticketId, orderId, tag, source, observedStatus } = entry
    entries.set(ticketId, {
      ticketId, orderId, tag,
      observedStatus: observedStatus === 'Pending' || observedStatus === 'In Progress' ? observedStatus : status,
      ...(source === 'selection' || source === 'gun' ? { source } : {}),
    })
  }
  return [...entries.values()]
}

export function readSavedScanQueue(value: unknown, status: AdvanceStatus): { unsent: ScanQueueEntry[]; sent: ScanQueueEntry[] } {
  if (Array.isArray(value)) return { unsent: [], sent: parseQueueEntries(value, status) }
  if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 2) return { unsent: [], sent: [] }
  const saved = value as { unsent?: unknown; sent?: unknown }
  const sent = parseQueueEntries(saved.sent, status)
  const sentIds = new Set(sent.map(entry => entry.ticketId))
  return { unsent: parseQueueEntries(saved.unsent, status).filter(entry => !sentIds.has(entry.ticketId)), sent }
}

function garmentKey(entry: ScanQueueEntry): string {
  return JSON.stringify([entry.orderId, normalizeGarmentTagId(entry.tag)])
}

export function scanGarmentCount(entries: readonly ScanQueueEntry[]): number {
  return new Set(entries.map(garmentKey)).size
}

export function nextAdvanceBatch(entries: readonly ScanQueueEntry[], department: Department): ScanQueueEntry[] {
  if (!usesDepartmentRouteSync(department)) return entries.slice(0, ADVANCE_BATCH_LIMIT)
  const groups = new Map<string, ScanQueueEntry[]>()
  for (const entry of entries) {
    const key = garmentKey(entry)
    const group = groups.get(key) ?? []
    group.push(entry)
    groups.set(key, group)
  }
  const batch: ScanQueueEntry[] = []
  for (const group of groups.values()) {
    if (batch.length + group.length <= ADVANCE_BATCH_LIMIT) batch.push(...group)
  }
  return batch
}

export function advanceSummary(result: Extract<JobTicketAdvanceResult, { kind: 'completed' }>, status: AdvanceStatus): string {
  const alreadyCompleted = result.skipped.filter(entry => entry.reason === 'already_completed').length
  return [
    `${result.advanced.length} ${status === 'Pending' ? 'started' : 'completed'}`,
    ...blockedSummary(result.blocked),
    `${result.skipped.length - alreadyCompleted} skipped`,
    ...(alreadyCompleted ? [`${alreadyCompleted} already completed`] : []),
    ...routeChangeSummary(result),
    ...(result.scoreFailed > 0 ? [`Score not saved for ${result.scoreFailed} job${result.scoreFailed === 1 ? '' : 's'}. Tell an admin.`] : []),
  ].join(' · ')
}

export interface OrderInfo {
  dueDate: string | null
  customerId: string | null
  customerName: string
  customerIndex: string | null
}

export function buildOrderInfo(tickets: readonly JobTicketDto[]): Map<string, OrderInfo> {
  const orders = new Map<string, OrderInfo>()
  for (const ticket of tickets) {
    if (orders.has(ticket.orderId)) continue
    orders.set(ticket.orderId, {
      dueDate: ticket.dueDate ?? null,
      customerId: ticket.customerId,
      customerName: ticket.customerName ?? ticket.orderId,
      customerIndex: ticket.customerIndex ?? '-',
    })
  }
  return orders
}

export interface DepartmentOrder extends OrderInfo {
  orderId: string
  tickets: JobTicketDto[]
  percentage: number
}

export const departments: Record<string, { code: Department; label: string }> = {
  washing: { code: 'Washing', label: 'Washing' },
  drycleaning: { code: 'DryCleaning', label: 'Dry Cleaning' },
  ironing: { code: 'Ironing', label: 'Ironing' },
  folding: { code: 'Folding', label: 'Folding' },
  packaging: { code: 'Packaging', label: 'Packaging' },
  logistics: { code: 'Logistics', label: 'Logistics' },
}

export const statusFilters: readonly StatusFilter[] = ['ALL', 'PENDING', 'IN PROGRESS', 'COMPLETED']

export function readDepartment(value: unknown): { code: Department; label: string } | null {
  return typeof value === 'string' && Object.hasOwn(departments, value) ? departments[value]! : null
}

export function readStatusFilter(value: unknown): StatusFilter {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' && statusFilters.includes(raw as StatusFilter) ? raw as StatusFilter : 'ALL'
}

export function readGrouper(value: unknown): Grouper {
  const raw = Array.isArray(value) ? value[0] : value
  return raw === 'item' ? 'item' : 'order'
}

export function filterTickets(tickets: readonly JobTicketDto[], filter: StatusFilter, department?: Department): JobTicketDto[] {
  return tickets.filter(ticket => isDepartmentWorkTicket(ticket, department)
    && (filter === 'ALL' || ticket.status.toUpperCase() === filter))
}

export function readDay(value: unknown): string | null {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw) && getSheetDateCalendar(raw)?.iso === raw ? raw : null
}

export function stepDayMonth(date: string, direction: -1 | 1): string {
  const target = addSheetDateDays(`${date.slice(0, 7)}-01`, direction < 0 ? -1 : 31)
  return `${target.slice(0, 7)}-01`
}

export function mergeTicketsById(primary: readonly JobTicketDto[], extra: readonly JobTicketDto[]): JobTicketDto[] {
  const seen = new Set(primary.map(ticket => ticket.id))
  return [...primary, ...extra.filter(ticket => !seen.has(ticket.id) && seen.add(ticket.id))]
}

export function filterTicketsForDay(tickets: readonly JobTicketDto[], filter: StatusFilter, date: string): JobTicketDto[] {
  return tickets.filter(ticket => ticketMatchesDay({
    status: ticket.status,
    dueDate: normalizeSheetDate(ticket.dueDate),
    startedAt: normalizeSheetDate(ticket.startedAt),
    completedAt: normalizeSheetDate(ticket.completedAt),
    deletedAt: ticket.deletedAt,
  }, filter, date))
}

export function countDayStatuses(tickets: readonly JobTicketDto[], date: string): Record<StatusFilter, number> {
  return Object.fromEntries(statusFilters.map(filter => [filter, filterTicketsForDay(tickets, filter, date).length])) as Record<StatusFilter, number>
}

export function packedDate(tickets: readonly JobTicketDto[]): string | null {
  if (!tickets.length || tickets.some(ticket => ticket.status !== 'Completed')) return null
  const dates = tickets.map(ticket => normalizeSheetDate(ticket.completedAt)).filter((date): date is string => date !== null)
  return dates.length ? dates.reduce((latest, date) => date > latest ? date : latest) : null
}

export function countDepartmentStatuses(tickets: readonly JobTicketDto[]): Record<StatusFilter, number> {
  const counts: Record<StatusFilter, number> = { ALL: tickets.length, PENDING: 0, 'IN PROGRESS': 0, COMPLETED: 0 }
  for (const ticket of tickets) {
    const key = ticket.status.toUpperCase() as StatusFilter
    if (key !== 'ALL' && key in counts) counts[key] += 1
  }
  return counts
}

export function completionPercentage(tickets: readonly JobTicketDto[]): number {
  return tickets.length === 0 ? 0 : Math.round(100 * tickets.filter(ticket => ticket.status === 'Completed').length / tickets.length)
}

function dueSortKey(dueDate: string | null): string {
  return normalizeSheetDate(dueDate) ?? '9999-12-31'
}

export function sortDepartmentTickets(tickets: readonly JobTicketDto[], orderInfo: ReadonlyMap<string, OrderInfo>): JobTicketDto[] {
  return [...tickets].sort((left, right) =>
    Number(left.laundryItemId === null) - Number(right.laundryItemId === null)
    || dueSortKey(orderInfo.get(left.orderId)?.dueDate ?? null).localeCompare(dueSortKey(orderInfo.get(right.orderId)?.dueDate ?? null))
    || String(left.orderId ?? '').localeCompare(String(right.orderId ?? ''))
    || (left.laundryItemId ?? '').localeCompare(right.laundryItemId ?? '')
    || left.stepNo - right.stepNo
    || (left.taskCode ?? '').localeCompare(right.taskCode ?? ''))
}

export function groupDepartmentOrders(tickets: readonly JobTicketDto[], orderInfo: ReadonlyMap<string, OrderInfo>): DepartmentOrder[] {
  const groups = new Map<string, JobTicketDto[]>()
  for (const ticket of tickets) {
    const group = groups.get(ticket.orderId) ?? []
    group.push(ticket)
    groups.set(ticket.orderId, group)
  }
  return [...groups].map(([orderId, orderTickets]) => ({
    orderId,
    dueDate: orderInfo.get(orderId)?.dueDate ?? null,
    customerId: orderInfo.get(orderId)?.customerId ?? null,
    customerName: orderInfo.get(orderId)?.customerName ?? orderId,
    customerIndex: orderInfo.get(orderId)?.customerIndex ?? null,
    tickets: orderTickets,
    percentage: completionPercentage(orderTickets),
  })).sort((left, right) => dueSortKey(left.dueDate).localeCompare(dueSortKey(right.dueDate)) || String(left.orderId ?? '').localeCompare(String(right.orderId ?? '')))
}

export function sortOrdersByScan(orders: readonly DepartmentOrder[], recent: readonly string[]): DepartmentOrder[] {
  const rank = new Map(recent.map((id, index) => [id, index]))
  const newest = (order: DepartmentOrder) => Math.max(-1, ...order.tickets.map(ticket => rank.get(ticket.id) ?? -1))
  return [
    ...orders.filter(order => newest(order) >= 0).sort((left, right) => newest(right) - newest(left))
      .map(order => ({ ...order, tickets: sortScannedFirst(order.tickets, recent) })),
    ...orders.filter(order => newest(order) < 0),
  ]
}
