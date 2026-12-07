// One-off (2026-12-07): fill JobTickets.item_id (column Z) on existing ITEM tickets.
// Same source as approval provisioning: the garment's linked order item (OrderGarments when the
// order has live rows, else LaundryPhotos) -> OrderItemForms.item_id. Only empty Z cells are written.
// Dry run: npx tsx --env-file=.env.local scripts/one-off/backfill-jobtickets-item-id.ts
// Write:   npx tsx --env-file=.env.local scripts/one-off/backfill-jobtickets-item-id.ts --write
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { jobTicketsDbContract } from '../../server/sheets/JobTickets/JobTickets.db-contract.js'
import { getGoogleAccessToken } from '../../server/shared/repositories/google-auth.js'

const WRITE = process.argv.includes('--write')
const HEADER = Object.keys(jobTicketsDbContract.row.shape)
const ITEM_ID_COLUMN = HEADER.indexOf('item_id')
const ID = HEADER.indexOf('id')
const ORDER_ID = HEADER.indexOf('order_id')
const TAG = HEADER.indexOf('laundry_item_id')
const SCOPE = HEADER.indexOf('scope')
const CHUNK = 1000
const valuesSchema = z.object({ values: z.array(z.array(z.string())).default([]) })

type Table = { header: string[], rows: string[][] }
type Target = { rowNumber: number, id: string, itemId: string }

function env(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

function normalizeTag(value: string): string {
  const tag = value.trim()
  return /^\d+$/.test(tag) ? tag.padStart(8, '0') : tag
}

async function main() {
  if (process.argv.slice(2).some(arg => arg !== '--write')) throw new Error('Only --write is supported')
  if (HEADER[ITEM_ID_COLUMN] !== 'item_id' || ITEM_ID_COLUMN !== 25) throw new Error('Contract no longer has item_id in column Z')
  console.log(`mode ${WRITE ? 'WRITE' : 'DRY RUN'}`)

  const token = await getGoogleAccessToken()
  const api = async (url: string, init?: RequestInit): Promise<unknown> => {
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } })
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
    return res.json()
  }
  const base = (spreadsheetId: string) => `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`
  const readTable = async (spreadsheetId: string, range: string): Promise<Table> => {
    const { values } = valuesSchema.parse(await api(`${base(spreadsheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`))
    const [header = [], ...rows] = values
    return { header, rows }
  }
  const column = (table: Table, name: string): number => {
    const index = table.header.indexOf(name)
    if (index < 0 || table.header.lastIndexOf(name) !== index) throw new Error(`Expected exactly one ${name} column`)
    return index
  }

  const jobTicketsId = env('JOB_TICKETS_SPREADSHEET_ID')
  const readTickets = async (): Promise<string[][]> => {
    const table = await readTable(jobTicketsId, 'JobTickets!A:Z')
    if (table.header.length !== HEADER.length || HEADER.some((name, i) => table.header[i] !== name)) {
      throw new Error(`JobTickets header mismatch: ${JSON.stringify(table.header)}`)
    }
    return table.rows.map(row => HEADER.map((_, i) => row[i] ?? ''))
  }

  const [tickets, garments, photos, lines] = await Promise.all([
    readTickets(),
    readTable(env('LAUNDRY_ITEMS_SPREADSHEET_ID'), 'OrderGarments'),
    readTable(env('ORDERS_SPREADSHEET_ID'), 'LaundryPhotos'),
    readTable(env('ORDERS_SPREADSHEET_ID'), 'OrderItemForms'),
  ])

  const catalogIdByLine = new Map<string, string>()
  for (const row of lines.rows) {
    const id = (row[column(lines, 'id')] ?? '').trim()
    const itemId = (row[column(lines, 'item_id')] ?? '').trim()
    if (id && itemId) catalogIdByLine.set(id, itemId)
  }

  // order_id -> tag -> catalog item ids, in sheet order (first wins, as in provisioning).
  const indexLinks = (table: Table, tagColumn: string) => {
    const byOrder = new Map<string, Map<string, string[]>>()
    for (const row of table.rows) {
      if ((row[column(table, 'deleted_at')] ?? '').trim()) continue
      const orderId = (row[column(table, 'order_id')] ?? '').trim()
      const tag = normalizeTag(row[column(table, tagColumn)] ?? '')
      if (!orderId || !tag) continue
      const tags = byOrder.get(orderId) ?? new Map<string, string[]>()
      byOrder.set(orderId, tags)
      const catalogId = catalogIdByLine.get((row[column(table, 'orderitem_id')] ?? '').trim())
      const found = tags.get(tag) ?? []
      if (catalogId) found.push(catalogId)
      tags.set(tag, found)
    }
    return byOrder
  }
  const garmentLinks = indexLinks(garments, 'laundry_item_id')
  const photoLinks = indexLinks(photos, 'item_id')

  const targets: Target[] = []
  const counts = { orderScope: 0, alreadySet: 0, noTag: 0, noLink: 0, ambiguous: 0 }
  for (const [index, row] of tickets.entries()) {
    if (row[SCOPE] !== 'ITEM') { counts.orderScope += 1; continue }
    if (row[ITEM_ID_COLUMN]!.trim()) { counts.alreadySet += 1; continue }
    const tag = normalizeTag(row[TAG]!)
    if (!tag) { counts.noTag += 1; continue }
    const orderId = row[ORDER_ID]!.trim()
    const source = garmentLinks.get(orderId) ?? photoLinks.get(orderId)
    const found = source?.get(tag) ?? []
    if (!found.length) { counts.noLink += 1; continue }
    if (new Set(found).size > 1) counts.ambiguous += 1
    targets.push({ rowNumber: index + 2, id: row[ID]!, itemId: found[0]! })
  }

  console.log(`JobTickets rows: ${tickets.length}`)
  console.log(`To fill: ${targets.length}`, counts)
  console.table(targets.slice(0, 10))
  if (!WRITE) { console.log('Dry run complete. Nothing written.'); return }
  if (!targets.length) { console.log('No targets. Nothing written.'); return }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupDirectory = new URL('./backups/', import.meta.url)
  await mkdir(backupDirectory, { recursive: true })
  const backupPath = fileURLToPath(new URL(`backfill-jobtickets-item-id-${timestamp}.json`, backupDirectory))
  await writeFile(backupPath, `${JSON.stringify({ spreadsheetId: jobTicketsId, sheet: 'JobTickets', targets }, null, 2)}\n`, { flag: 'wx' })
  console.log(`Target list saved: ${backupPath}`)

  // Recheck right before writing: same id at the row, Z still empty.
  const current = await readTickets()
  const ready = targets.filter(target => {
    const row = current[target.rowNumber - 2]
    return row?.[ID] === target.id && !row[ITEM_ID_COLUMN]!.trim()
  })
  console.log(`Recheck: ${ready.length} eligible, ${targets.length - ready.length} skipped`)
  for (let start = 0; start < ready.length; start += CHUNK) {
    const chunk = ready.slice(start, start + CHUNK)
    await api(`${base(jobTicketsId)}/values:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ valueInputOption: 'RAW', data: chunk.map(t => ({ range: `JobTickets!Z${t.rowNumber}`, values: [[t.itemId]] })) }),
    })
    console.log(`Wrote ${start + chunk.length}/${ready.length}`)
  }

  const after = await readTickets()
  const failures = ready.filter(t => after[t.rowNumber - 2]?.[ID] !== t.id || after[t.rowNumber - 2]?.[ITEM_ID_COLUMN] !== t.itemId)
  if (failures.length) {
    console.table(failures.slice(0, 20))
    throw new Error(`Verification FAILED: ${failures.length} rows do not hold the expected item_id`)
  }
  console.log(`Verification PASSED: ${ready.length} rows hold their item_id.`)
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
