import { readFile } from 'node:fs/promises'
import { getOrderFormRepository } from '../../server/sheets/OrderForm/OrderForm.repository.js'
import { getJobTicketsRepository } from '../../server/sheets/JobTickets/JobTickets.repository.js'
const kept = new Set((JSON.parse(await readFile(new URL('kept-open.json', import.meta.url), 'utf8')) as any[]).map(r => r.orderId))
const orders = new Map((await getOrderFormRepository().read()).map(o => [String(o.id), o]))
const open = (await getJobTicketsRepository().read()).filter(t => !t.deleted_at && (t.status === 'Pending' || t.status === 'In Progress'))
const groups: Record<string, { tickets: number, orders: Set<string> }> = {}
for (const t of open) {
  const o = orders.get(String(t.order_id))
  const key = !o ? 'order not in OrderForm' : kept.has(String(t.order_id)) ? 'kept-open (recent)' : `order status ${o.status} / customer ${o.customer_id ? 'yes' : 'no'} / received ${o.received_date ? 'yes' : 'no'}`
  groups[key] ??= { tickets: 0, orders: new Set() }
  groups[key].tickets++; groups[key].orders.add(String(t.order_id))
}
for (const [k, v] of Object.entries(groups)) console.log(k, '| tickets', v.tickets, '| orders', v.orders.size, '|', [...v.orders].slice(0, 5).join(' '))
