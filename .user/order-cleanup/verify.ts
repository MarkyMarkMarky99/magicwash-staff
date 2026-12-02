import { readFile } from 'node:fs/promises'
import { getOrderFormRepository } from '../../server/sheets/OrderForm/OrderForm.repository.js'
import { getJobTicketsRepository } from '../../server/sheets/JobTickets/JobTickets.repository.js'
const list: Array<{ orderId: string }> = JSON.parse(await readFile(new URL(process.argv[2] ?? 'to-close.json', import.meta.url), 'utf8'))
const ids = new Set(list.map(r => r.orderId))
const orders = await getOrderFormRepository().read()
const tickets = await getJobTicketsRepository().read()
const notDone = orders.filter(o => ids.has(String(o.id)) && o.status !== 'COMPLETED')
const open = tickets.filter(t => ids.has(String(t.order_id)) && !t.deleted_at && (t.status === 'Pending' || t.status === 'In Progress'))
const byDept: Record<string, number> = {}
for (const t of tickets) if (!t.deleted_at && (t.status === 'Pending' || t.status === 'In Progress')) byDept[String(t.department)] = (byDept[String(t.department)] ?? 0) + 1
console.log({ listed: ids.size, notCompleted: notDone.map(o => `${o.id}:${o.status}`), openTicketsLeftOnListed: open.length, openTicketsNowAllOrdersByDept: byDept })
