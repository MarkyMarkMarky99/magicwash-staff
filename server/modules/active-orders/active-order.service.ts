import { z } from 'zod'
import { activeOrderRowSchema } from '../../../contracts/active-orders/active-order-api.schema.js'
import { normalizeSheetTimestamp } from '../../../shared/utils/bangkok-datetime.js'
import { getJobTicketsRepository } from '../../sheets/JobTickets/JobTickets.repository.js'
import { getOrderFormRepository } from '../../sheets/OrderForm/OrderForm.repository.js'
import type { SheetRepositoryContract } from '../../shared/repositories/sheet-repository.contract.js'

type ActiveOrderRow = z.infer<typeof activeOrderRowSchema>
type StageProgress = Pick<ActiveOrderRow, 'stage' | 'completedJobs' | 'totalJobs' | 'dryCleaning'>
type ActiveOrderReader = Pick<SheetRepositoryContract<Record<string, unknown>>, 'readRaw' | 'queryBuilder'>
type RawJobTicket = { department?: unknown; status?: unknown; deleted_at?: unknown }

const ACTIVE_STATUSES = ['PENDING', 'RECEIVED', 'SUBMITTED', 'APPROVED']
const DEPARTMENT_STAGES = [
  { stage: 'WASHING', departments: ['Washing', 'DryCleaning'] },
  { stage: 'IRONING', departments: ['Ironing'] },
  { stage: 'FOLDING', departments: ['Folding'] },
  { stage: 'PACKAGING', departments: ['Packaging'] },
] as const
const COUNTED_DEPARTMENTS = DEPARTMENT_STAGES.flatMap(({ departments }) => [...departments])
const dueDateSchema = z.string().date()

export function resolveActiveOrderStage(status: string, tickets: readonly RawJobTicket[]): StageProgress {
  const noProgress = { completedJobs: 0, totalJobs: 0, dryCleaning: false }
  if (status !== 'APPROVED') return { stage: 'BEFORE_APPROVE', ...noProgress }

  const liveTickets = tickets.filter(ticket => ticket.status !== 'Cancelled' && !cellText(ticket.deleted_at))
  let hasJobs = false
  for (const { stage, departments } of DEPARTMENT_STAGES) {
    const jobs = liveTickets.filter(ticket => departments.some(department => department === ticket.department))
    if (jobs.length > 0) hasJobs = true

    const unfinished = jobs.filter(ticket => ticket.status !== 'Completed')
    if (unfinished.length > 0) {
      return {
        stage,
        completedJobs: jobs.length - unfinished.length,
        totalJobs: jobs.length,
        dryCleaning: stage === 'WASHING' && unfinished.some(ticket => ticket.department === 'DryCleaning'),
      }
    }
  }
  return { stage: hasJobs ? 'READY' : 'NO_JOBS', ...noProgress }
}

function cellText(value: unknown): string {
  return String(value ?? '').trim()
}

function normalizeQuantity(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null
  const text = cellText(value)
  const quantity = Number(text)
  return text !== '' && Number.isFinite(quantity) ? quantity : null
}

function normalizeDueDate(value: unknown): string | null {
  const text = cellText(value)
  const sourceDate = /^(\d{4}-\d{2}-\d{2})[T ]/.exec(text)
  if (sourceDate && !dueDateSchema.safeParse(sourceDate[1]).success) return null

  const timestamp = normalizeSheetTimestamp(text)
  const match = /^(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}:\d{2}$/.exec(timestamp)
  const result = dueDateSchema.safeParse(match?.[1])
  return result.success ? result.data : null
}

export class ActiveOrderService {
  constructor(
    private readonly orderRepository: () => ActiveOrderReader = getOrderFormRepository,
    private readonly ticketRepository: () => ActiveOrderReader = getJobTicketsRepository,
  ) {}

  async get(): Promise<ActiveOrderRow[]> {
    const [orders, tickets] = await Promise.all([this.readOrders(), this.readTickets()])
    const ticketsByOrder = new Map<string, RawJobTicket[]>()
    for (const ticket of tickets) {
      const orderId = cellText(ticket.order_id)
      if (!orderId) continue
      const group = ticketsByOrder.get(orderId)
      if (group) group.push(ticket)
      else ticketsByOrder.set(orderId, [ticket])
    }

    const rows: ActiveOrderRow[] = []
    for (const order of orders) {
      const orderId = cellText(order.id)
      const status = cellText(order.status)
      if (!orderId || !ACTIVE_STATUSES.includes(status)) continue
      rows.push(activeOrderRowSchema.parse({
        orderId,
        orderNumber: cellText(order.order_number) || null,
        customerId: cellText(order.customer_id),
        dueDate: normalizeDueDate(order.due_date),
        serviceType: cellText(order.service_type) || null,
        quantity: normalizeQuantity(order.quantity),
        ...resolveActiveOrderStage(status, ticketsByOrder.get(orderId) ?? []),
      }))
    }

    return rows.sort((a, b) => {
      if (a.dueDate !== b.dueDate) {
        if (a.dueDate === null) return 1
        if (b.dueDate === null) return -1
        return a.dueDate.localeCompare(b.dueDate)
      }
      return a.orderId.localeCompare(b.orderId)
    })
  }

  private async readOrders() {
    const repository = this.orderRepository()
    const q = repository.queryBuilder()
    const selection = q.select(['id', 'order_number', 'customer_id', 'due_date', 'service_type', 'status', 'quantity']).build()
    const statuses = ACTIVE_STATUSES.map(status => `${q.col('status')} = ${q.lit('status', status)}`).join(' or ')
    return repository.readRaw(`${selection} where (${statuses})`)
  }

  private async readTickets() {
    const repository = this.ticketRepository()
    const q = repository.queryBuilder()
    const selection = q.select(['order_id', 'department', 'status', 'deleted_at']).where({ scope: 'ITEM' }).build()
    const departments = COUNTED_DEPARTMENTS.map(department => `${q.col('department')} = ${q.lit('department', department)}`).join(' or ')
    return repository.readRaw(`${selection} and (${departments})`)
  }
}
