import { getOrderFormRepository } from '../../server/sheets/OrderForm/OrderForm.repository.js'
import { getJobTicketsRepository } from '../../server/sheets/JobTickets/JobTickets.repository.js'
const id = process.argv[2]
const [o] = await getOrderFormRepository().read({ where: { id } })
console.log(o.id, o.status, o.updated_at, o.updated_by, o.received_date)
for (const t of await getJobTicketsRepository().read({ where: { order_id: id } })) console.log(t.id, t.status, t.started_at, t.started_by, t.completed_at, t.scanned_by)
