// One-off (2026-12-28): add the Folding step to WASH garments of APPROVED orders provisioned before
// the Folding department existed. Packaging moves from step 2 to 3 first, then Folding is appended at
// step 2, so an interrupted run never leaves two tickets on one step. Safe to run again.
// Folding is Pending, or Completed without KPI when the garment already reached Packaging or a bag.
// Prerequisites: Folding code deployed, active WorkRates row FLD-STANDARD | Folding | 2, no open stock-take.
// Dry run: npx tsx --env-file=.env.local scripts/one-off/backfill-jobtickets-folding.ts
// Write:   npx tsx --env-file=.env.local scripts/one-off/backfill-jobtickets-folding.ts --write
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { z } from 'zod'
import { getJobTicketsRepository } from '../../server/sheets/JobTickets/JobTickets.repository.js'
import type { jobTicketsRowSchema } from '../../server/sheets/JobTickets/JobTickets.db-contract.js'
import { buildJobTicketId } from '../../server/modules/work-orders/job-ticket-provisioning.js'
import { getGoogleAccessToken } from '../../server/shared/repositories/google-auth.js'
import { formatBangkokTimestamp } from '../../server/shared/utils/bangkok-timestamp.js'

type TicketRow = z.infer<typeof jobTicketsRowSchema>
export type SheetRow = Record<string, string | undefined>
export interface FoldingSources {
  orders: SheetRow[]
  lines: SheetRow[]
  garments: SheetRow[]
  photos: SheetRow[]
  tickets: SheetRow[]
  bags: SheetRow[]
}
export interface FoldingPlan {
  moves: string[]
  appends: Array<Partial<TicketRow> & Pick<TicketRow, 'id' | 'order_id' | 'status'>>
  done: number
  /** Skipped garments, plus migrated ones whose existing progress is inconsistent (reason starts with "check"). */
  reports: Array<{ orderId: string; tag: string; reason: string }>
}

const ACTOR = 'AI'
const FOLDING = { department: 'Folding', taskCode: 'FLD-STANDARD' } as const
const MINUTES = 2
const NOTE = 'Folding backfill: garment had already reached Packaging; no Folding scan or KPI.'

const TASK_CODES: Record<string, string> = { Washing: 'WSH-STANDARD', Folding: 'FLD-STANDARD', Packaging: 'PCK-STANDARD' }
const OPEN_OR_DONE = ['Pending', 'In Progress', 'Completed']
const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIMESTAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/
const TEXT_COLUMNS = ['order_id', 'laundry_item_id', 'item_id', 'customer_id', 'order_name', 'special_instructions', 'notes', 'photo_evidence_url'] as const

const text = (value: string | undefined): string => (value ?? '').trim()
const tagOf = (value: string | undefined): string => /^\d+$/.test(text(value)) ? text(value).padStart(8, '0') : text(value)

function groupBy(rows: readonly SheetRow[], column: string): Map<string, SheetRow[]> {
  const groups = new Map<string, SheetRow[]>()
  for (const row of rows) {
    const key = text(row[column])
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return groups
}

export function planFoldingBackfill(sources: FoldingSources, now: string): FoldingPlan {
  const plan: FoldingPlan = { moves: [], appends: [], done: 0, reports: [] }
  const linesById = new Map(sources.lines.filter(line => text(line.id)).map(line => [`${text(line.order_id)}|${text(line.id)}`, line]))
  const live = (rows: readonly SheetRow[]) => rows.filter(row => !text(row.deleted_at))
  const garmentsByOrder = groupBy(live(sources.garments), 'order_id')
  const photosByOrder = groupBy(live(sources.photos), 'order_id')
  const ticketsByOrder = groupBy(sources.tickets, 'order_id')
  const ticketIds = new Set(sources.tickets.map(ticket => text(ticket.id)))
  const bagged = new Set(sources.bags.map(bag => `${text(bag.order_id)}|${tagOf(bag.laundry_item_id)}`))

  for (const order of sources.orders) {
    if (text(order.status) !== 'APPROVED') continue
    const orderId = text(order.id)
    // Same garment source and service type as approval provisioning.
    const garments = garmentsByOrder.get(orderId)?.map(row => ({ tag: tagOf(row.laundry_item_id), lineId: text(row.orderitem_id) }))
      ?? photosByOrder.get(orderId)?.map(row => ({ tag: tagOf(row.item_id), lineId: text(row.orderitem_id) }))
      ?? []
    const servicesByTag = new Map<string, Set<string>>()
    for (const { tag, lineId } of garments) {
      if (!tag) { plan.reports.push({ orderId, tag, reason: 'garment without a tag' }); continue }
      const line = linesById.get(`${orderId}|${lineId}`)
      const services = servicesByTag.get(tag) ?? new Set<string>()
      servicesByTag.set(tag, services.add(text(line ? line.service_type : order.service_type)))
    }

    for (const [tag, services] of servicesByTag) {
      const report = (reason: string) => plan.reports.push({ orderId, tag, reason })
      if (services.has('')) { report('garment without a service type'); continue }
      if (!services.has('WASH')) continue
      if (services.size > 1) { report(`conflicting services: ${[...services].join(', ')}`); continue }

      const all = (ticketsByOrder.get(orderId) ?? [])
        .filter(ticket => text(ticket.scope) === 'ITEM' && tagOf(ticket.laundry_item_id) === tag && text(ticket.department) !== 'Tagging')
      const route = live(all)
      const of = (department: string) => route.filter(ticket => text(ticket.department) === department)
      const [washing, packaging, folding] = [of('Washing'), of('Packaging'), of('Folding')]
      const wash = washing[0]
      const pack = packaging[0]
      if (!wash || !pack || washing.length > 1 || packaging.length > 1 || folding.length > 1
        || route.length !== washing.length + packaging.length + folding.length) {
        report(`unexpected route: ${route.map(ticket => `${text(ticket.department)}@${text(ticket.step_no)}`).join(', ') || 'no tickets'}`)
        continue
      }
      const odd = route.find(ticket => !OPEN_OR_DONE.includes(text(ticket.status)) || text(ticket.task_code) !== TASK_CODES[text(ticket.department)])
      if (odd) { report(`unexpected ${text(odd.department)} ticket: ${text(odd.task_code) || 'no task'}, ${text(odd.status) || 'no status'}`); continue }
      const packStep = text(pack.step_no)
      if (text(wash.step_no) !== '1' || !['2', '3'].includes(packStep) || (folding[0] && text(folding[0].step_no) !== '2')) {
        report('unexpected step numbers')
        continue
      }
      const packStatus = text(pack.status)
      const isBagged = bagged.has(`${orderId}|${tag}`)
      const passed = packStatus !== 'Pending' || isBagged
      const warnings = [
        passed && text(wash.status) !== 'Completed' ? 'Washing still open' : '',
        isBagged && packStatus === 'Pending' ? 'bagged but Packaging Pending' : '',
        passed && folding[0] && text(folding[0].status) !== 'Completed' ? 'Folding still open' : '',
      ].filter(Boolean)
      const warn = () => { if (warnings.length) report(`check: past Folding, ${warnings.join(', ')}`) }

      if (folding[0]) {
        warn()
        if (packStep === '2') plan.moves.push(text(pack.id))
        else plan.done += 1
        continue
      }

      const laundryItemId = tag
      const id = buildJobTicketId(orderId, laundryItemId, FOLDING)
      if (ticketIds.has(id) || all.some(ticket => text(ticket.department) === FOLDING.department)) { report('a deleted Folding ticket exists'); continue }
      const dueDate = text(pack.due_date)
      const passedAt = text(pack.started_at) || text(pack.completed_at) || now
      if ((dueDate && !DATE.test(dueDate)) || (passed && !TIMESTAMP.test(passedAt))) { report(`unexpected date format: ${dueDate}, ${passedAt}`); continue }
      warn()
      if (packStep === '2') plan.moves.push(text(pack.id))
      const notes = text(pack.notes)
      // The Packaging ticket already carries the order and garment fields provisioning would copy.
      plan.appends.push({
        id,
        order_id: orderId,
        laundry_item_id: laundryItemId,
        item_id: text(pack.item_id) || null,
        scope: 'ITEM',
        task_code: FOLDING.taskCode,
        department: FOLDING.department,
        step_no: 2,
        customer_id: text(pack.customer_id) || null,
        order_name: text(pack.order_name) || null,
        due_date: dueDate || null,
        special_instructions: text(pack.special_instructions) || null,
        notes: (passed ? [notes, NOTE].filter(Boolean).join('\n') : notes) || null,
        status: passed ? 'Completed' : 'Pending',
        ...(passed ? { started_at: passedAt, completed_at: passedAt, updated_by: ACTOR } : {}),
        photo_evidence_url: text(pack.photo_evidence_url) || null,
        created_by: ACTOR,
        work_minutes: MINUTES,
      })
    }
  }
  return plan
}

/** Rows are written as USER_ENTERED; the apostrophe keeps numeric tags and formula-like notes as text. */
export function toSheetRow(row: FoldingPlan['appends'][number]): FoldingPlan['appends'][number] {
  const forced = Object.fromEntries(TEXT_COLUMNS.flatMap(column => row[column] ? [[column, `'${row[column]}`]] : []))
  return { ...row, ...forced }
}

export function verifyFoldingBackfill(plan: FoldingPlan, tickets: readonly SheetRow[]): string[] {
  const byId = groupBy(tickets.filter(ticket => !text(ticket.deleted_at)), 'id')
  const only = (id: string) => { const rows = byId.get(id) ?? []; return rows.length === 1 ? rows[0] : undefined }
  const badMoves = plan.moves.filter(id => text(only(id)?.step_no) !== '3')
  const badAppends = plan.appends.filter(row => {
    const saved = only(row.id)
    return !saved || text(saved.order_id) !== row.order_id || text(saved.laundry_item_id) !== row.laundry_item_id
      || text(saved.scope) !== 'ITEM' || text(saved.department) !== row.department || text(saved.task_code) !== row.task_code
      || text(saved.step_no) !== '2' || Number(text(saved.work_minutes) || NaN) !== MINUTES
      || text(saved.due_date) !== (row.due_date ?? '')
      // Staff may already have moved a Pending ticket on; a historical one must stay Completed.
      || (row.status === 'Completed'
        ? text(saved.status) !== 'Completed' || text(saved.completed_at) !== row.completed_at
        : !OPEN_OR_DONE.includes(text(saved.status)))
  }).map(row => row.id)
  return [...badMoves, ...badAppends]
}

export function hasFoldingRate(rates: readonly SheetRow[]): boolean {
  const rows = rates.filter(rate => text(rate.task_code) === FOLDING.taskCode)
  return rows.length === 1 && text(rows[0]!.department) === FOLDING.department
    && Number(text(rows[0]!.minutes)) === MINUTES && text(rows[0]!.active).toUpperCase() === 'TRUE'
}

async function main() {
  const args = process.argv.slice(2)
  if (args.some(arg => arg !== '--write')) throw new Error('Only --write is supported')
  const write = args.includes('--write')
  console.log(`mode ${write ? 'WRITE' : 'DRY RUN'}`)

  const token = await getGoogleAccessToken()
  const readTable = async (variable: string, tab: string): Promise<SheetRow[]> => {
    const spreadsheetId = process.env[variable]
    if (!spreadsheetId) throw new Error(`${variable} is not set`)
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(tab)}?valueRenderOption=FORMATTED_VALUE`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) throw new Error(`${tab}: ${res.status} ${await res.text()}`)
    const { values = [] } = await res.json() as { values?: string[][] }
    const [header = [], ...rows] = values
    return rows.map(row => Object.fromEntries(header.map((name, index) => [name, row[index] ?? ''])))
  }
  const readPlan = async (): Promise<FoldingPlan & { tickets: SheetRow[] }> => {
    const [orders, lines, garments, photos, tickets, bags] = await Promise.all([
      readTable('ORDERS_SPREADSHEET_ID', 'OrderForm'),
      readTable('ORDERS_SPREADSHEET_ID', 'OrderItemForms'),
      readTable('LAUNDRY_ITEMS_SPREADSHEET_ID', 'OrderGarments'),
      readTable('ORDERS_SPREADSHEET_ID', 'LaundryPhotos'),
      readTable('JOB_TICKETS_SPREADSHEET_ID', 'JobTickets'),
      readTable('ORDERS_SPREADSHEET_ID', 'BagItems'),
    ])
    return { ...planFoldingBackfill({ orders, lines, garments, photos, tickets, bags }, formatBangkokTimestamp(new Date())), tickets }
  }

  const [{ tickets: _tickets, ...plan }, rates] = await Promise.all([readPlan(), readTable('WORK_SPREADSHEET_ID', 'WorkRates')])
  const byOrder = new Map<string, { pending: number; completed: number }>()
  for (const row of plan.appends) {
    const counts = byOrder.get(row.order_id) ?? { pending: 0, completed: 0 }
    counts[row.status === 'Pending' ? 'pending' : 'completed'] += 1
    byOrder.set(row.order_id, counts)
  }
  const rateReady = hasFoldingRate(rates)
  console.log({ packagingToStep3: plan.moves.length, foldingToAdd: plan.appends.length, alreadyDone: plan.done, reported: plan.reports.length, rateReady })
  console.table([...byOrder].map(([orderId, counts]) => ({ orderId, ...counts })))
  if (plan.reports.length) console.table(plan.reports)
  if (plan.appends[0]) console.log('sample row', plan.appends[0])
  if (!write) { console.log('Dry run complete. Nothing written.'); return }
  if (!rateReady) throw new Error(`WorkRates needs one active ${FOLDING.taskCode} row for Folding with ${MINUTES} minutes`)
  if (!plan.moves.length && !plan.appends.length) { console.log('No targets. Nothing written.'); return }

  const directory = new URL('./backups/', import.meta.url)
  await mkdir(directory, { recursive: true })
  const path = fileURLToPath(new URL(`backfill-jobtickets-folding-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, directory))
  await writeFile(path, `${JSON.stringify(plan, null, 2)}\n`, { flag: 'wx' })
  console.log(`Plan saved: ${path}`)

  const repository = getJobTicketsRepository()
  if (plan.moves.length) {
    await repository.updateMany(plan.moves.map(id => ({ keyValue: id, patch: { step_no: 3, updated_by: ACTOR } })))
    console.log(`Moved ${plan.moves.length} Packaging tickets to step 3`)
  }
  if (plan.appends.length) {
    await repository.batchAppend(plan.appends.map(toSheetRow))
    console.log(`Added ${plan.appends.length} Folding tickets`)
  }

  const after = await readPlan()
  const failures = verifyFoldingBackfill(plan, after.tickets)
  if (failures.length) throw new Error(`Verification FAILED for ${failures.length} tickets: ${failures.slice(0, 20).join(', ')}`)
  if (after.moves.length || after.appends.length) {
    throw new Error(`Verification FAILED: ${after.moves.length} moves and ${after.appends.length} Folding tickets still missing`)
  }
  console.log(`Verification PASSED: ${plan.moves.length} moved, ${plan.appends.length} added, ${after.reports.length} still reported.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
  })
}
