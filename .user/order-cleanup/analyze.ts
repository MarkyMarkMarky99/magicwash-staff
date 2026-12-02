import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { getOrderFormRepository } from '../../server/sheets/OrderForm/OrderForm.repository.js'
import { getJobTicketsRepository } from '../../server/sheets/JobTickets/JobTickets.repository.js'
import { orderFormMapper } from '../../server/modules/work-orders/work-order.mapping.js'

const TODAY = '2026-11-17'
const CUTOFF = '2026-10-17'
const outputDirectory = new URL('./', import.meta.url)
// Enforce read-only network access even if an imported implementation changes.
const originalFetch = globalThis.fetch
const reads: { sheet: string; method: string }[] = []
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  assert(method === 'GET' && url.origin === 'https://docs.google.com'
    && /^\/spreadsheets\/d\/[^/]+\/gviz\/tq$/.test(url.pathname), 'Only GViz GET reads are allowed')
  reads.push({ sheet: url.searchParams.get('sheet') ?? '', method })
  return originalFetch(input, init)
}

function text(value: unknown): string {
  return value == null ? '' : String(value).trim()
}

function validDay(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  return year >= 1900 && year <= 9999 && date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10) : null
}

function normalizeDate(value: unknown): string | null {
  const raw = text(value)
  const gviz = /^Date\(\s*(\d{4}),\s*(\d{1,2}),\s*(\d{1,2})(?:,\s*\d{1,2}){0,3}\s*\)$/.exec(raw)
  if (gviz) return validDay(Number(gviz[1]), Number(gviz[2]) + 1, Number(gviz[3]))
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(raw)
  if (!iso) return null
  const day = validDay(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  if (!day) return null
  if (/[T ].*(?:Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
    const timestamp = new Date(raw)
    if (!Number.isFinite(timestamp.getTime())) return null
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(timestamp)
  }
  return day
}

assert.equal(normalizeDate('Date(2026,0,2)'), '2026-01-02')
assert.equal(normalizeDate('Date(2026,10,17,0,0,0)'), TODAY)
assert.equal(normalizeDate('Date(2026,1,30)'), null)
assert.equal(normalizeDate('2026-11-16T18:00:00Z'), TODAY)
assert.equal(normalizeDate(''), null)

const [orderRows, ticketRows] = await Promise.all([
  getOrderFormRepository().read(), getJobTicketsRepository().read(),
])
const blankSheetRows = orderRows.filter(raw => Object.values(raw).every(value => text(value) === '')).length
const orders = orderRows.map((raw, index) => {
  const row = orderFormMapper.toApi<Record<string, unknown>>(raw)
  return {
    orderId: text(row.orderId), customerId: text(row.customerId),
    receivedDate: normalizeDate(row.receivedDate), status: text(row.status),
    rawReceivedDate: row.receivedDate ?? null, sheetRow: index + 2,
  }
}).filter((_, index) => Object.values(orderRows[index]).some(value => text(value) !== ''))
type Order = typeof orders[number]
type Counts = Record<string, { Pending: number; 'In Progress': number; total: number }>
const expectedStatuses = new Set(['PENDING', 'RECEIVED', 'SUBMITTED', 'APPROVED', 'COMPLETED', 'CANCELLED'])
const expectedTicketStatuses = new Set(['Pending', 'In Progress', 'Completed', 'Cancelled'])
const departments = ['Tagging', 'Washing', 'DryCleaning', 'Ironing', 'Packaging', 'Logistics']
function emptyCounts(): Counts {
  return Object.fromEntries(departments.map(department => [department, { Pending: 0, 'In Progress': 0, total: 0 }]))
}
const ticketsByOrder = new Map<string, Counts>()
const openTicketsWithoutId: unknown[] = []
for (const ticket of ticketRows) {
  if (!(ticket.deleted_at == null || ticket.deleted_at === '')
    || (ticket.status !== 'Pending' && ticket.status !== 'In Progress')) continue
  if (!text(ticket.id)) { openTicketsWithoutId.push(ticket); continue }
  const id = text(ticket.order_id)
  const counts = ticketsByOrder.get(id) ?? emptyCounts()
  const department = text(ticket.department) || '(missing)'
  counts[department] ??= { Pending: 0, 'In Progress': 0, total: 0 }
  counts[department][ticket.status]++
  counts[department].total++
  ticketsByOrder.set(id, counts)
}
const newestByCustomer = new Map<string, Order>()
for (const order of orders) {
  if (!order.customerId || !order.receivedDate || !order.orderId || order.status === 'CANCELLED') continue
  const previous = newestByCustomer.get(order.customerId)
  if (!previous || order.receivedDate > previous.receivedDate!
    || (order.receivedDate === previous.receivedDate && order.orderId < previous.orderId)) {
    newestByCustomer.set(order.customerId, order)
  }
}
const toClose: any[] = []
const kept: any[] = []
const unknown: any[] = []
const open = orders.filter(order => order.status !== 'COMPLETED' && order.status !== 'CANCELLED')
for (const order of open) {
  const base = {
    orderId: order.orderId, customerId: order.customerId,
    receivedDate: order.receivedDate, status: order.status,
    openTickets: ticketsByOrder.get(order.orderId) ?? emptyCounts(),
  }
  const reasons = [!order.customerId && 'missingCustomerId',
    !order.receivedDate && (text(order.rawReceivedDate) ? 'invalidReceivedDate' : 'missingReceivedDate'),
    !order.orderId && 'missingOrderId'].filter(Boolean)
  if (reasons.length) { unknown.push({ ...base, reasons, rawReceivedDate: order.rawReceivedDate, sheetRow: order.sheetRow }); continue }
  const newer = newestByCustomer.get(order.customerId)
  if (newer && newer.orderId !== order.orderId && newer.receivedDate! > order.receivedDate!) {
    toClose.push({ ...base, rule: 'A', newerOrderId: newer.orderId, newerReceivedDate: newer.receivedDate })
  } else if (order.receivedDate! < CUTOFF) {
    toClose.push({ ...base, rule: 'B', newerReceivedDate: null })
  } else kept.push({ ...base, reason: 'No strictly later non-cancelled order; receivedDate on/after cutoff' })
}
for (const rows of [toClose, kept, unknown]) rows.sort((a, b) =>
  (a.receivedDate ?? '').localeCompare(b.receivedDate ?? '') || a.orderId.localeCompare(b.orderId))
assert.equal(open.length, toClose.length + kept.length + unknown.length)
for (const row of toClose) {
  assert(row.customerId && row.receivedDate && row.orderId)
  if (row.rule === 'A') assert(row.newerReceivedDate > row.receivedDate && row.newerOrderId !== row.orderId)
  else assert(row.receivedDate < CUTOFF)
}
function countValues(values: string[]) {
  return values.reduce<Record<string, number>>((counts, value) => {
    counts[value || '(blank)'] = (counts[value || '(blank)'] ?? 0) + 1
    return counts
  }, {})
}
const totalTickets = emptyCounts()
for (const order of toClose) for (const [department, counts] of Object.entries(order.openTickets) as [string, Counts[string]][]) {
  totalTickets[department] ??= { Pending: 0, 'In Progress': 0, total: 0 }
  totalTickets[department].Pending += counts.Pending
  totalTickets[department]['In Progress'] += counts['In Progress']
  totalTickets[department].total += counts.total
}
const sameDayGroups = new Map<string, Order[]>()
for (const order of orders) {
  if (!order.customerId || !order.receivedDate) continue
  const key = `${order.customerId}|${order.receivedDate}`
  sameDayGroups.set(key, [...(sameDayGroups.get(key) ?? []), order])
}
const idCounts = countValues(orders.map(order => order.orderId))
const ruleA = toClose.filter(order => order.rule === 'A')
const ruleB = toClose.filter(order => order.rule === 'B')
const report = {
  today: TODAY, cutoffExclusive: CUTOFF, capturedAt: new Date().toISOString(), networkReads: reads,
  totals: { allOrders: orders.length, blankSheetRowsExcluded: blankSheetRows, allTickets: ticketRows.length, openOrders: open.length,
    toClose: toClose.length, ruleA: ruleA.length, ruleB: ruleB.length, kept: kept.length, unknown: unknown.length },
  toCloseByStatus: countValues(toClose.map(order => order.status)),
  totalOpenTicketsByDepartment: totalTickets,
  totalOpenTickets: Object.values(totalTickets).reduce((sum, counts) => sum + counts.total, 0),
  samples: { A: ruleA.slice(0, 10), B: ruleB.slice(0, 10) },
  anomalies: {
    unexpectedOrderStatuses: countValues(orders.filter(order => !expectedStatuses.has(order.status)).map(order => order.status)),
    unexpectedTicketStatuses: countValues(ticketRows.filter(ticket => !expectedTicketStatuses.has(text(ticket.status))).map(ticket => text(ticket.status))),
    unexpectedDepartments: countValues(ticketRows.filter(ticket => !departments.includes(text(ticket.department))).map(ticket => text(ticket.department))),
    duplicateOrderIds: Object.entries(idCounts).filter(([id, count]) => id !== '(blank)' && count > 1),
    futureOrders: orders.filter(order => order.receivedDate && order.receivedDate > TODAY),
    invalidNonemptyDates: orders.filter(order => !order.receivedDate && text(order.rawReceivedDate)),
    missingFieldsAllStatuses: orders.filter(order => !order.customerId || !order.receivedDate || !order.orderId),
    sameDayGroups: [...sameDayGroups.values()].filter(group => group.length > 1).length,
    largestSameDayGroups: [...sameDayGroups.values()].filter(group => group.length > 1)
      .sort((a, b) => b.length - a.length || a[0].customerId.localeCompare(b[0].customerId)).slice(0, 20)
      .map(group => ({ customerId: group[0].customerId, receivedDate: group[0].receivedDate,
        count: group.length, orderIds: group.map(order => order.orderId), statuses: countValues(group.map(order => order.status)) })),
    openTicketsWithoutId,
    duplicateTicketIds: Object.entries(countValues(ticketRows.map(ticket => text(ticket.id))))
      .filter(([id, count]) => id !== '(blank)' && count > 1),
  },
  notes: [
    'Only open orders are partitioned into to-close, kept-open, and unknown.',
    'Unknown includes missing customer/date/order ID and invalid dates; missing fields across all statuses are also reported.',
    'Rule A uses the latest dated non-CANCELLED order, with order ID ascending as the same-day evidence tie-breaker.',
    'Ticket counts match completion handler: non-deleted Pending/In Progress rows with a nonempty ID.',
    'GViz may suppress minority cell types in mixed-type columns; no write APIs or alternate data repair were used.',
  ],
}
await mkdir(outputDirectory, { recursive: true })
for (const [name, data] of Object.entries({ 'to-close': toClose, 'kept-open': kept, unknown, report })) {
  await writeFile(new URL(`${name}.json`, outputDirectory), JSON.stringify(data, null, 2) + '\n')
}
console.log(JSON.stringify({ totals: report.totals, toCloseByStatus: report.toCloseByStatus,
  totalOpenTicketsByDepartment: totalTickets, totalOpenTickets: report.totalOpenTickets,
  unknownReasons: countValues(unknown.flatMap(order => order.reasons)),
  unknownWithoutOrderId: unknown.filter(order => !order.orderId).length,
  unexpectedOrderStatuses: report.anomalies.unexpectedOrderStatuses }, null, 2))
