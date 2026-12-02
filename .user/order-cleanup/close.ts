// Close orders listed in to-close.json as COMPLETED, mirroring WorkOrderService.update(status COMPLETED):
// every open (Pending/In Progress), non-deleted ticket of the order becomes Completed with no score.
// Usage: npx tsx --env-file=.env.local .user/order-cleanup/close.ts <limit|all>
import { readFile, writeFile } from 'node:fs/promises'
import { getOrderFormRepository } from '../../server/sheets/OrderForm/OrderForm.repository.js'
import { getJobTicketsRepository } from '../../server/sheets/JobTickets/JobTickets.repository.js'
import { formatBangkokTimestamp } from '../../server/shared/utils/bangkok-timestamp.js'

const ACTOR = 'AI'
// The live app shares the 60 reads/min quota; leave it room.
const pause = () => new Promise(resolve => setTimeout(resolve, 20000))
const CHUNK = 50
const dir = new URL('./', import.meta.url)
const limitArg = process.argv[2] ?? '1'
const list: Array<{ orderId: string }> = JSON.parse(await readFile(new URL(process.argv[3] ?? 'to-close.json', dir), 'utf8'))
const done = new Set<string>(JSON.parse(await readFile(new URL('closed.json', dir), 'utf8').catch(() => '[]')))
const pending = list.map(row => row.orderId).filter(id => !done.has(id))
const targets = limitArg === 'all' ? pending : pending.slice(0, Number(limitArg))
if (!targets.length) { console.log('nothing to do'); process.exit(0) }

const orders = await getOrderFormRepository().read()
const tickets = await getJobTicketsRepository().read()
const byId = new Map(orders.map(row => [String(row.id ?? ''), row]))
const wanted = new Set<string>()
for (const id of targets) {
  const order = byId.get(id)
  if (!order) { console.log('missing', id); continue }
  if (order.status === 'CANCELLED') { done.add(id); continue }
  // An order already COMPLETED by an interrupted run still gets its open tickets closed.
  wanted.add(id)
}
const timestamp = formatBangkokTimestamp(new Date())
const openTickets = tickets.filter(row => wanted.has(String(row.order_id ?? '')) && typeof row.id === 'string' && row.id
  && (row.deleted_at == null || row.deleted_at === '') && (row.status === 'Pending' || row.status === 'In Progress'))

const stamp = Date.now()
await writeFile(new URL(`backup-${stamp}.json`, dir), JSON.stringify({
  orders: [...wanted].map(id => { const o = byId.get(id)!; return { id, status: o.status, updated_at: o.updated_at, updated_by: o.updated_by } }),
  tickets: openTickets.map(t => ({ id: t.id, status: t.status, started_at: t.started_at, started_by: t.started_by, completed_at: t.completed_at, scanned_by: t.scanned_by, updated_by: t.updated_by })),
}, null, 1))

const ids = [...wanted]
for (let i = 0; i < ids.length; i += CHUNK) {
  const chunk = ids.slice(i, i + CHUNK)
  const chunkSet = new Set(chunk)
  const chunkTickets = openTickets.filter(t => chunkSet.has(String(t.order_id)))
  const toUpdate = chunk.filter(id => byId.get(id)!.status !== 'COMPLETED')
  if (toUpdate.length) {
    await getOrderFormRepository().updateMany(toUpdate.map(keyValue => ({ keyValue, patch: { status: 'COMPLETED', updated_by: ACTOR } })))
    await pause()
  }
  for (let j = 0; j < chunkTickets.length; j += CHUNK) {
    await getJobTicketsRepository().updateMany(chunkTickets.slice(j, j + CHUNK).map(row => ({
      keyValue: row.id as string,
      patch: {
        status: 'Completed' as const, completed_at: timestamp,
        ...(!row.started_at ? { started_at: timestamp, ...(!row.started_by ? { started_by: ACTOR } : {}) } : {}),
        scanned_by: ACTOR, updated_by: ACTOR,
      },
    })))
    await pause()
  }
  chunk.forEach(id => done.add(id))
  await writeFile(new URL('closed.json', dir), JSON.stringify([...done]))
  console.log(`closed ${Math.min(i + CHUNK, ids.length)}/${ids.length} orders (tickets in chunk: ${chunkTickets.length})`)
}
console.log(`done: ${ids.length} orders, ${openTickets.length} tickets`)
