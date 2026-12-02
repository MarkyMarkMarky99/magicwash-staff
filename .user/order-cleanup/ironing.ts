import { getOrderFormRepository } from '../../server/sheets/OrderForm/OrderForm.repository.js'
import { getJobTicketsRepository } from '../../server/sheets/JobTickets/JobTickets.repository.js'
const orders = new Map((await getOrderFormRepository().read()).map(o => [String(o.id), o]))
const all = await getJobTicketsRepository().read()
const open = all.filter(t => t.department === 'Ironing' && !t.deleted_at && (t.status === 'Pending' || t.status === 'In Progress'))
const by = new Map<string, number>()
for (const t of open) by.set(String(t.order_id), (by.get(String(t.order_id)) ?? 0) + 1)
const rows = [...by].map(([id, n]) => { const o = orders.get(id); const washOpen = all.filter(t => t.order_id === id && t.department === 'Washing' && (t.status === 'Pending' || t.status === 'In Progress') && !t.deleted_at).length; return { id, n, washOpen, date: String(o?.received_date), status: o?.status, cust: o?.customer_id } }).sort((a, b) => b.n - a.n)
console.log('ironing open', open.length, 'orders', rows.length, 'pending', open.filter(t => t.status === 'Pending').length)
const blocked = rows.reduce((s, r) => s + Math.min(r.n, r.washOpen), 0)
console.log('ironing tickets whose washing is still open (approx)', blocked)
for (const r of rows.slice(0, 15)) console.log(r.id, r.n, 'washOpen', r.washOpen, r.date, r.status, r.cust)
