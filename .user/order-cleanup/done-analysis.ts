// Throwaway, read-only analysis. Run with npx tsx --env-file=.env.local .user/order-cleanup/done-analysis.ts
// --offline recomputes from the local snapshot without any network requests.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { getOrderFormRepository } from '../../server/sheets/OrderForm/OrderForm.repository.js'
import { getJobTicketsRepository } from '../../server/sheets/JobTickets/JobTickets.repository.js'
import { getOrderImagesRepository } from '../../server/sheets/OrderImages/OrderImages.repository.js'
import { getBagItemsRepository } from '../../server/sheets/BagItems/BagItems.repository.js'
import { getAppointmentsRepository } from '../../server/sheets/Appointments/Appointments.repository.js'
import { getInvoicesRepository } from '../../server/sheets/Invoices/Invoices.repository.js'
import { getInvoiceItemsRepository } from '../../server/sheets/InvoiceItems/InvoiceItems.repository.js'
import { getPaymentsRepository } from '../../server/sheets/Payments/Payments.repository.js'
import { getWorkTransactionsRepository } from '../../server/sheets/WorkTransactions/WorkTransactions.repository.js'
import { computeInvoiceLine, computeInvoiceTotal, type CalculatorAdjustment } from '../../shared/utils/invoice-calculator.js'

type Row = Record<string, any>
const dir = new URL('./', import.meta.url)
const TODAY = '2026-11-17'
const DAY = 86400000
const text = (v: unknown): string => v == null ? '' : String(v).trim()
const live = (r: Row): boolean => !text(r.deleted_at ?? r.DeletedAt)
const departments = ['Tagging', 'Washing', 'DryCleaning', 'Ironing', 'Packaging', 'Logistics']
const rank: Record<string, number> = { Tagging: 0, Washing: 1, DryCleaning: 1, Ironing: 2, Packaging: 3, Logistics: 4 }
const classes = ['LIKELY_DONE', 'PROBABLY_DONE', 'IN_PROGRESS']

// GViz dates and timestamps without offsets are Bangkok local time; ISO offsets retain their instant.
function timestamp(value: unknown): number | null {
  const raw = text(value)
  if (!raw) return null
  const gv = /^Date\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})(?:\s*,\s*(\d{1,2}))?(?:\s*,\s*(\d{1,2}))?(?:\s*,\s*(\d{1,2}))?(?:\s*,\s*(\d{1,3}))?\s*\)$/.exec(raw)
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/.exec(raw)
  const legacy = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw)
  if (gv || iso || legacy) {
    const m = gv ?? iso ?? legacy!
    const y = Number(legacy ? m[3] : m[1]), mo = Number(m[2]) - (gv ? 0 : 1), d = Number(legacy ? m[1] : m[3])
    const h = Number(m[4] ?? 0), min = Number(m[5] ?? 0), s = Number(m[6] ?? 0)
    const ms = Number(gv ? m[7] ?? 0 : (m[7] ?? '').padEnd(3, '0'))
    const date = new Date(Date.UTC(y, mo, d, h, min, s, ms))
    if (y < 1900 || date.getUTCFullYear() !== y || date.getUTCMonth() !== mo || date.getUTCDate() !== d || h > 23 || min > 59 || s > 59) return null
    return date.getTime() - 7 * 3600000
  }
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
    const t = Date.parse(raw)
    return Number.isFinite(t) ? t : null
  }
  return null
}
function localTime(t: number | null): string | null {
  return t == null ? null : new Date(t + 7 * 3600000).toISOString().replace('T', ' ').slice(0, 19)
}
const date = (v: unknown) => localTime(timestamp(v))?.slice(0, 10) ?? null
const days = (a: string, b: string) => (timestamp(a)! - timestamp(b)!) / DAY
assert.equal(date('Date(2026,10,17,0,0,0)'), TODAY)
assert.equal(date('Date(2026,1,30)'), null)
assert.equal(date('2026-11-16T18:00:00Z'), TODAY)
assert.equal(date('17/11/2026 10:12:15'), TODAY)
function group(rows: Row[], field: string): Map<string, Row[]> {
  const result = new Map<string, Row[]>()
  for (const r of rows) { const key = text(r[field]); const list = result.get(key) ?? []; list.push(r); result.set(key, list) }
  return result
}
function counts(values: string[]): Record<string, number> {
  const result: Record<string, number> = {}
  for (const v of values) result[v || '(blank)'] = (result[v || '(blank)'] ?? 0) + 1
  return result
}
function distribution(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const quantile = (p: number) => {
    if (!sorted.length) return null
    const i = (sorted.length - 1) * p, lo = Math.floor(i)
    return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo)
  }
  return { n: sorted.length, median: quantile(.5), p75: quantile(.75), p90: quantile(.9), min: sorted[0] ?? null, max: sorted.at(-1) ?? null }
}

const requests: Row[] = []
const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  assert(method === 'GET' && url.origin === 'https://docs.google.com' && /^\/spreadsheets\/d\/[^/]+\/gviz\/tq$/.test(url.pathname), 'Only GViz GET reads allowed')
  const sheet = url.searchParams.get('sheet')!
  assert(!requests.some(r => r.sheet === sheet), `Duplicate sheet read: ${sheet}`)
  assert.equal(url.searchParams.get('tq')?.toLowerCase().trim(), 'select *')
  requests.push({ sheet, method, at: new Date().toISOString() })
  return originalFetch(input, { ...init, redirect: 'error' })
}
let sheets: Record<string, Row[]>
let capturedAt: string
let snapshotRequests: Row[]
if (process.argv.includes('--offline')) {
  const cached = JSON.parse(await readFile(new URL('done-analysis-snapshot.json', dir), 'utf8'))
  sheets = cached.sheets; capturedAt = cached.capturedAt; snapshotRequests = cached.requests
} else {
  sheets = {}
  const readers = [getOrderFormRepository, getJobTicketsRepository, getOrderImagesRepository, getBagItemsRepository, getAppointmentsRepository, getInvoicesRepository, getInvoiceItemsRepository, getPaymentsRepository, getWorkTransactionsRepository]
  const names = ['OrderForm', 'JobTickets', 'OrderImages', 'BagItems', 'Appointments', 'Invoices', 'InvoiceItems', 'Payments', 'WorkTransactions']
  for (let i = 0; i < readers.length; i++) {
    if (i) await new Promise(resolve => setTimeout(resolve, 6000))
    console.log(`Reading ${names[i]} once, in full...`)
    sheets[names[i]] = await readers[i]().read() as Row[]
    console.log(`${names[i]}: ${sheets[names[i]].length} rows`)
  }
  capturedAt = new Date().toISOString()
  snapshotRequests = [...requests]
  await writeFile(new URL('done-analysis-snapshot.json', dir), JSON.stringify({ capturedAt, requests, sheets }))
}
// Preserve the raw snapshot, but expose normalized Bangkok literals everywhere in analysis evidence.
sheets = Object.fromEntries(Object.entries(sheets).map(([name, rows]) => [name, rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, /^Date\(/.test(text(value)) ? localTime(timestamp(value)) : value])))]))
const kept = JSON.parse(await readFile(new URL('kept-open.json', dir), 'utf8')) as Row[]
const keptIds = new Set(kept.map(r => text(r.orderId)))
const closedIds = new Set<string>(JSON.parse(await readFile(new URL('closed.json', dir), 'utf8')))
const orders = sheets.OrderForm.filter(r => text(r.id))
const tickets = sheets.JobTickets.filter(live)
const byOrder = group(tickets, 'order_id')
const transactions = group(sheets.WorkTransactions, 'job_ticket_id')
const automatedActor = (v: unknown) => /^(?:AI|admin(?:-bulk.*)?|unknown|claude.*|codex.*)$/i.test(text(v))
const human = (t: Row) => text(t.scanned_by) !== '' && ![t.scanned_by, t.updated_by].some(automatedActor)
const hasEarn = (t: Row) => (transactions.get(text(t.id)) ?? []).some(r => r.type === 'EARN' && text(r.created_by) && !automatedActor(r.created_by))
const baselineRows: Row[] = [], rejected: Row[] = []
for (const o of orders) {
  const ts = byOrder.get(text(o.id)) ?? []
  if (!ts.length || !ts.every(t => t.status === 'Completed')) continue
  const reasons: string[] = []
  if (closedIds.has(text(o.id))) reasons.push('known cleanup closure')
  if (!ts.every(human)) reasons.push('AI/admin/automation/unknown or missing scanner')
  if (ts.some(t => [t.scanned_by, t.updated_by].some(v => /admin|bulk|backlog|cleanup|codex|claude|unknown/i.test(text(v))))) reasons.push('administrative/automation/test/unknown completion actor')
  // complete-order explicitly skips EARN. A missing EARN on a score-eligible ticket
  // is ambiguous (legacy data / failed scoring / admin closure), so exclude conservatively.
  if (ts.some(t => typeof t.work_minutes === 'number' && !hasEarn(t))) reasons.push('score-eligible completion lacks human EARN (possible admin closure)')
  if (!ts.some(hasEarn)) reasons.push('no human EARN corroboration')
  const received = date(o.received_date)
  const times = ts.map(t => timestamp(t.completed_at))
  const last = times.every(t => t != null) ? Math.max(...times as number[]) : null
  const completionDay = localTime(last)?.slice(0, 10) ?? null
  if (!received || !completionDay || completionDay < received || completionDay > TODAY) reasons.push('missing/invalid/out-of-range dates')
  if (reasons.length) rejected.push({ orderId: text(o.id), reasons })
  else baselineRows.push({ orderId: text(o.id), service_type: text(o.service_type), receivedDate: received, lastCompletion: localTime(last), days: days(completionDay!, received!) })
}
const overall = distribution(baselineRows.map(r => r.days))
const byService = Object.fromEntries(['WSIR', 'IRON', 'DRCL', 'WASH'].map(s => [s, distribution(baselineRows.filter(r => r.service_type === s).map(r => r.days))]))
const bagByOrder = group(sheets.BagItems, 'order_id'), imagesByOrder = group(sheets.OrderImages, 'order_id')
const invoiceById = new Map(sheets.Invoices.filter(live).map(r => [text(r.invoice_number), r]))
const itemsByInvoice = group(sheets.InvoiceItems, 'invoice_number'), itemsByOrder = group(sheets.InvoiceItems, 'source_order_id')
const paymentsByInvoice = group(sheets.Payments.filter(live), 'invoice_number')
function adjustments(value: unknown): CalculatorAdjustment[] {
  let parsed: unknown
  try { parsed = JSON.parse(text(value) || '[]') } catch { return [] }
  return Array.isArray(parsed) ? parsed.filter(a => a && ['FIXED', 'PERCENT'].includes(a.calculation) && typeof a.value === 'number') : []
}
const openOrders = orders.filter(o => !['COMPLETED', 'CANCELLED'].includes(text(o.status).toUpperCase()))
const analysis = openOrders.map(o => {
  const id = text(o.id), customerId = text(o.customer_id), receivedDate = date(o.received_date)
  const ts = byOrder.get(id) ?? [], open = ts.filter(t => ['Pending', 'In Progress'].includes(t.status))
  const completed = ts.filter(t => t.status === 'Completed')
  const openTickets = Object.fromEntries(departments.map(d => [d, { Pending: open.filter(t => t.department === d && t.status === 'Pending').length, 'In Progress': open.filter(t => t.department === d && t.status === 'In Progress').length, total: open.filter(t => t.department === d).length }]))
  const activity = ts.flatMap(t => [timestamp(t.started_at), timestamp(t.completed_at)]).filter((t): t is number => t != null)
  const last = activity.length ? Math.max(...activity) : null
  const lastDate = localTime(last)?.slice(0, 10) ?? null
  const ageDays = receivedDate ? days(TODAY, receivedDate) : null
  const daysSinceLastActivity = lastDate ? days(TODAY, lastDate) : null
  const inversions = completed.flatMap(t => {
    const earlier = open.filter(p => rank[p.department] < rank[t.department])
    return earlier.length ? [{ completedTicketId: t.id, department: t.department, completedAt: localTime(timestamp(t.completed_at)), scannedBy: t.scanned_by, updatedBy: t.updated_by, human: human(t), earlierOpenDepartments: [...new Set(earlier.map(p => p.department))], sameGarmentEarlierOpenTicketIds: earlier.filter(p => p.laundry_item_id && p.laundry_item_id === t.laundry_item_id).map(p => p.id) }] : []
  })
  const bagItems = bagByOrder.get(id) ?? []
  const weightPhotos = (imagesByOrder.get(id) ?? []).filter(r => text(r.image_type).toUpperCase() === 'WEIGHT')
  const logBag = ts.filter(t => text(t.task_code).startsWith('LOG-BAG'))
  const invoiceIds = [...new Set([text(o.invoice_id), ...(itemsByOrder.get(id) ?? []).map(r => text(r.invoice_number))].filter(Boolean))]
  const invoiceEvidence = invoiceIds.map(invoiceId => {
    const invoice = invoiceById.get(invoiceId), items = itemsByInvoice.get(invoiceId) ?? [], payments = paymentsByInvoice.get(invoiceId) ?? []
    const grandTotal = invoice && items.length ? computeInvoiceTotal(items.map(i => computeInvoiceLine({ quantity: Number(i.quantity) || 0, unitPrice: Number(i.unit_price) || 0, adjustments: adjustments(i.adjustments) }).netTotal), adjustments(invoice.adjustments)) : null
    const verifiedPaid = payments.filter(p => p.status === 'VERIFIED').reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    const paid = Boolean(invoice && invoice.status === 'ISSUED' && grandTotal != null && grandTotal > 0 && verifiedPaid >= grandTotal)
    return { invoiceId, linkedOnOrder: text(o.invoice_id) === invoiceId, linkedViaItems: (itemsByOrder.get(id) ?? []).some(i => text(i.invoice_number) === invoiceId), status: invoice?.status ?? null, customerMatches: invoice ? text(invoice.customer_id) === customerId : null, grandTotal, verifiedPaid, paid, payments: payments.map(p => ({ paymentId: p.payment_id, status: p.status, amount: p.amount, paidAt: localTime(timestamp(p.paid_at)) })) }
  })
  const deliveryEvidence = sheets.Appointments.filter(live).filter(a => a.AppointmentType === 'DELIVERY' && ['COMPLETED', 'CONFIRMED'].includes(a.Status) && receivedDate && date(a.AppointmentDate) && date(a.AppointmentDate)! > receivedDate && date(a.AppointmentDate)! < TODAY && ((customerId && text(a.CustomerID) === customerId) || text(a.DeliveryOrderID) === id)).map(a => ({ appointmentId: a.AppointmentID, date: date(a.AppointmentDate), status: a.Status, customerId: text(a.CustomerID), deliveryOrderId: text(a.DeliveryOrderID), match: text(a.DeliveryOrderID) === id ? 'ORDER_LINK' : 'CUSTOMER_ONLY', conflictingOrderLink: Boolean(text(a.DeliveryOrderID) && text(a.DeliveryOrderID) !== id) }))
  const reasons: string[] = []
  for (const a of deliveryEvidence.filter(a => !a.conflictingOrderLink)) reasons.push(`Past DELIVERY ${a.appointmentId} ${a.date} ${a.status} (${a.match}${a.status === 'CONFIRMED' ? '; scheduled, not proof of delivery' : ''})`)
  if (bagItems.length) reasons.push(`${bagItems.length} BagItems rows in ${new Set(bagItems.map(b => text(b.bag_id))).size} bags`)
  if (weightPhotos.some(p => text(p.image_path))) reasons.push(`${weightPhotos.filter(p => text(p.image_path)).length} WEIGHT photos`)
  if (logBag.some(t => t.status === 'Completed' && human(t))) reasons.push('Human-completed LOG-BAG ticket')
  if (completed.some(t => t.department === 'Packaging' && human(t))) reasons.push('Human-completed Packaging ticket')
  for (const i of invoiceEvidence.filter(i => i.paid && i.customerMatches)) reasons.push(`Invoice ${i.invoiceId}: VERIFIED paid ${i.verifiedPaid} / total ${i.grandTotal} (payment can precede completion)`)
  for (const d of [...new Set(inversions.filter(i => i.human).map(i => i.department))]) reasons.push(`Human-completed ${d} while earlier department still open`)
  const serviceBaseline = byService[text(o.service_type)]
  const thresholds = serviceBaseline?.n >= 20 ? serviceBaseline : overall
  const thresholdSource = serviceBaseline?.n >= 20 ? text(o.service_type) : 'overall (service sample <20)'
  const idleDays = daysSinceLastActivity ?? ageDays
  let classification = 'LIKELY_DONE'
  if (!reasons.length) {
    if (ageDays != null && idleDays != null && thresholds.p90 != null && thresholds.p75 != null && ageDays > thresholds.p90 && idleDays > thresholds.p75) {
      classification = 'PROBABLY_DONE'
      reasons.push(`Age ${ageDays}d > p90 ${thresholds.p90}d; ${lastDate ? 'no ticket activity for' : 'no ticket activity recorded; age used for idle proxy'} ${idleDays}d > p75 ${thresholds.p75}d (${thresholdSource})`)
    } else {
      classification = 'IN_PROGRESS'
      reasons.push(ageDays == null ? 'Received date missing/invalid; insufficient evidence' : thresholds.p90 == null ? 'No usable baseline; insufficient direct evidence' : `Within turnaround or inactivity threshold: age ${ageDays}d, idle ${idleDays}d, p90 ${thresholds.p90}d / p75 ${thresholds.p75}d (${thresholdSource})`)
    }
  }
  const furthest = [...completed].sort((a, b) => (rank[b.department] ?? -1) - (rank[a.department] ?? -1))[0]?.department ?? null
  return { orderId: id, orderNumber: o.order_number, orderName: o.order_name, keptOpen: keptIds.has(id), status: o.status, receivedDate, ageDays, service_type: o.service_type, customerId, openTickets, totalOpenTickets: open.length, furthestCompletedDepartment: furthest, lastTicketActivity: localTime(last), daysSinceLastActivity, laterDepartmentCompletedWhileEarlierOpen: inversions.length > 0, inversions, packagingEvidence: { bagItems, weightPhotos, logBagTickets: logBag.map(t => ({ ticketId: t.id, taskCode: t.task_code, status: t.status, completedAt: localTime(timestamp(t.completed_at)), scannedBy: t.scanned_by, updatedBy: t.updated_by })) }, invoiceIdOnOrder: o.invoice_id ?? null, invoiceEvidence, deliveryEvidence, classification, reasons, thresholdSource, thresholds, warnings: [ ...(overall.n === 0 ? ['No qualifying normal-scan baseline: age-only PROBABLY_DONE cannot be assigned; residual IN_PROGRESS means insufficient evidence'] : []), ...(activity.some(t => t > timestamp(TODAY)! + DAY) ? ['Future ticket activity timestamp'] : []), ...(inversions.some(i => !i.human) ? ['Some later completions are automated/admin or lack scanner; not used as physical-finish evidence'] : []) ] }
})
const totalsByClass = Object.fromEntries(classes.map(c => [c, analysis.filter(o => o.classification === c).length]))
const openTicketsByClass = Object.fromEntries(classes.map(c => [c, Object.fromEntries(departments.map(d => [d, { Pending: analysis.filter(o => o.classification === c).reduce((n, o) => n + o.openTickets[d].Pending, 0), 'In Progress': analysis.filter(o => o.classification === c).reduce((n, o) => n + o.openTickets[d]['In Progress'], 0), total: analysis.filter(o => o.classification === c).reduce((n, o) => n + o.openTickets[d].total, 0) }]))]))
const diagnostics = {
  sheetRows: Object.fromEntries(Object.entries(sheets).map(([s, rows]) => [s, rows.length])),
  keptOpenFileCount: keptIds.size, analyzedOpenOrders: analysis.length, keptStillOpen: analysis.filter(o => o.keptOpen).length, openNotInKeptFile: analysis.filter(o => !o.keptOpen).map(o => o.orderId), keptNoLongerOpen: [...keptIds].filter(id => !analysis.some(o => o.orderId === id)),
  baselineRejectedReasons: counts(rejected.flatMap(r => r.reasons)),
  openOrdersWithSignal: {
    bagItems: analysis.filter(o => o.packagingEvidence.bagItems.length).length,
    weightPhotos: analysis.filter(o => o.packagingEvidence.weightPhotos.some(p => text(p.image_path))).length,
    logBagTickets: analysis.filter(o => o.packagingEvidence.logBagTickets.length).length,
    invoiceIdOnOrder: analysis.filter(o => text(o.invoiceIdOnOrder)).length,
    invoiceLinkViaItems: analysis.filter(o => o.invoiceEvidence.some(i => i.linkedViaItems)).length,
    paidInvoice: analysis.filter(o => o.invoiceEvidence.some(i => i.paid && i.customerMatches)).length,
    matchingPastDelivery: analysis.filter(o => o.deliveryEvidence.length).length,
    completedPastDelivery: analysis.filter(o => o.deliveryEvidence.some(a => a.status === 'COMPLETED' && !a.conflictingOrderLink)).length,
    confirmedOnlyPastDelivery: analysis.filter(o => o.deliveryEvidence.length && o.deliveryEvidence.every(a => a.status === 'CONFIRMED')).length,
    laterDepartmentCompleted: analysis.filter(o => o.inversions.length).length,
    humanLaterDepartmentCompleted: analysis.filter(o => o.inversions.some(i => i.human)).length,
    noTicketActivity: analysis.filter(o => !o.lastTicketActivity).length,
  },
  appointmentTypes: counts(sheets.Appointments.map(a => text(a.AppointmentType))), appointmentStatuses: counts(sheets.Appointments.map(a => text(a.Status))), imageTypes: counts(sheets.OrderImages.map(i => text(i.image_type))), workTransactionTypes: counts(sheets.WorkTransactions.map(t => text(t.type))),
}
const report = { asOf: TODAY, timeZone: 'Asia/Bangkok', capturedAt, readOnly: true, snapshotReadRequests: snapshotRequests, networkRequestsThisRun: requests, methodology: [
  'All nine sheets read once in full, sequentially with 6-second spacing; only GViz GET requests permitted. Local snapshot enables offline recomputation.',
  'Calendar days in Bangkok; fractional quantiles use linear interpolation. Deleted tickets/appointments/invoices/payments excluded. Baseline requires every live ticket Completed, a nonblank human scanner, no AI/admin/unknown/claude/codex scanned_by/updated_by, human EARN for every numeric work_minutes ticket, and at least one human EARN per order. Known cleanup closures excluded. Missing EARN is ambiguous, not proof of admin closure; this conservative exclusion may bias the baseline.',
  'No orders qualify for the strict baseline in this snapshot. The four apparent candidates after AI-only filtering all contain codex:logistics-backlog-cleanup completions at 2026-10-31 19:30:16. Their contaminated apparent median 6.5 / p75 15.75 / p90 27.9 days MUST NOT be used as normal scanning turnaround. Null percentiles mean not estimable, not zero days. Thus no age-only PROBABLY_DONE classifications can be supported.',
  'Washing and DryCleaning are parallel rank; department inversions do not claim every garment finished. Same-garment inversions are listed separately.',
  'LIKELY_DONE uses valid past DELIVERY (including CONFIRMED per requested rule), BagItems, WEIGHT photo, human-completed LOG-BAG/Packaging, fully VERIFIED-paid positive invoice, or human later-department completion while an earlier department is open. Conflicting delivery order links do not trigger classification.',
  'PROBABLY_DONE requires age > service p90 and idle > service p75; use overall when service n<20. If activity is absent, receivedDate supplies an explicit inactivity proxy. IN_PROGRESS is the residual class, not proof work is ongoing.',
  'Invoices are recomputed with the existing invoice calculator; only ISSUED, positive-total invoices fully covered by VERIFIED payments count as paid. Payment and partial packaging can precede whole-order completion.',
  'CONFIRMED is scheduling evidence, not actual delivery. Customer-only appointment matches can refer to other orders. GViz can suppress minority cell types; blank evidence is not proof of absence. No alternate reads or writes were made.',
], baseline: { overall, byService, includedOrders: baselineRows, excludedAllCompletedOrders: rejected }, countsPerClass: totalsByClass, keptCountsPerClass: counts(analysis.filter(o => o.keptOpen).map(o => o.classification)), openTicketsPerDepartmentPerClass: openTicketsByClass, diagnostics, orders: analysis }
assert.equal(analysis.length, Object.values(totalsByClass).reduce((a, b) => a + b, 0))
assert.equal(analysis.reduce((n, o) => n + o.totalOpenTickets, 0), Object.values(openTicketsByClass).flatMap(Object.values).reduce((n, r) => n + r.total, 0))
await writeFile(new URL('done-analysis.json', dir), JSON.stringify(report, null, 2) + '\n')
console.log('BASELINE DAYS', JSON.stringify({ overall, byService }, null, 2))
console.log('COUNTS', JSON.stringify(totalsByClass))
console.log('OPEN TICKETS BY DEPARTMENT / CLASS', JSON.stringify(openTicketsByClass, null, 2))
console.log('| Order | Kept | Service | Received | Age d | Idle d | Class | Reasons |')
console.log('|---|---|---|---|---:|---:|---|---|')
for (const o of analysis.filter(o => o.classification !== 'IN_PROGRESS').sort((a, b) => a.classification.localeCompare(b.classification) || (b.ageDays ?? 0) - (a.ageDays ?? 0))) console.log(`| ${o.orderId} | ${o.keptOpen} | ${o.service_type} | ${o.receivedDate} | ${o.ageDays} | ${o.daysSinceLastActivity ?? 'none'} | ${o.classification} | ${o.reasons.join('; ').replaceAll('|', '/')} |`)
console.log('SIGNAL DIAGNOSTICS', JSON.stringify(diagnostics, null, 2))
