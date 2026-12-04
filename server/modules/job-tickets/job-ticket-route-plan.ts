import type { z } from 'zod'
import { normalizeGarmentTagId } from '../../../shared/utils/garment-tag-id.js'
import type { jobTicketsRowSchema } from '../../sheets/JobTickets/JobTickets.db-contract.js'
import type { SheetRowUpdate } from '../../shared/repositories/sheet-repository.contract.js'
import { sheetTimestamp } from '../../shared/utils/sheet-timestamp.js'
import type { JobTicketAdvanceResponse, TransitionRequest } from './job-ticket-transition.service.js'
import { hasStartedAt } from './job-ticket-started-at.js'

type Row = z.infer<typeof jobTicketsRowSchema>
type Ticket = Partial<Row>
export type RouteTicket = Ticket & Required<Pick<Row, 'id' | 'order_id' | 'department' | 'step_no'>> & { laundry_item_id: string }
type Result = Extract<JobTicketAdvanceResponse, { kind: 'completed' }>
type Blocked = Result['blocked'][number]
type Change = Result['reset'][number]

export function routeKey(orderId: string, tag: string): string {
  return JSON.stringify([orderId, tag])
}

export function routeTag(value: unknown): string | null {
  const tag = normalizeGarmentTagId(value)
  return tag?.trim() ? tag : null
}

export function normalizeRouteSnapshot(rows: readonly Ticket[], orderIds: Set<string>): Ticket[] {
  return rows.flatMap(ticket => {
    const orderId = String(ticket.order_id ?? '')
    if (ticket.deleted_at || !orderIds.has(orderId)) return []
    return [{
      ...ticket, order_id: orderId, laundry_item_id: routeTag(ticket.laundry_item_id),
      started_at: sheetTimestamp(ticket.started_at), completed_at: sheetTimestamp(ticket.completed_at),
      updated_at: sheetTimestamp(ticket.updated_at),
    }]
  })
}

export function isRouteTicket(ticket: Ticket): ticket is RouteTicket {
  return ticket.scope === 'ITEM' && !!ticket.laundry_item_id && Number.isFinite(ticket.step_no)
    && !!ticket.id && !!ticket.department && !!ticket.order_id
}

export function routeEligible(ticket: RouteTicket, entry: TransitionRequest['tickets'][number], request: TransitionRequest): boolean {
  return request.allowedSourceStatuses.some(status => status === ticket.status
    || (status === 'In Progress' && ticket.status === 'Pending' && entry.observedStatus === 'Pending'))
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function compareSteps(a: RouteTicket, b: RouteTicket): number {
  return a.step_no - b.step_no || compareIds(a.id, b.id)
}

interface RoutePlan {
  target: RouteTicket
  sameGarment: string[]
  members: Ticket[]
  baseline: Array<Pick<Ticket, 'id' | 'status' | 'started_at' | 'completed_at' | 'updated_at'>>
  blocked?: Blocked
  updates: SheetRowUpdate<Row>[]
  autoCompleted: Change[]
  reset: Change[]
  checkBagItems: boolean
  bagExempt: boolean
}

export function buildRoutePlan(
  selected: RouteTicket[], order: readonly Ticket[], request: TransitionRequest, timestamp: string,
): RoutePlan {
  const [target, ...others] = selected.sort(compareSteps) as [RouteTicket, ...RouteTicket[]]
  const members = order.filter(row => row.scope === 'ITEM' && row.laundry_item_id === target.laundry_item_id)
  const steps = members.filter(isRouteTicket).sort(compareSteps)
  const plan: RoutePlan = {
    target: {
      id: target.id, order_id: target.order_id, laundry_item_id: target.laundry_item_id,
      department: target.department, step_no: target.step_no,
      started_at: target.started_at, started_by: target.started_by, completed_at: target.completed_at,
      work_minutes: request.targetStatus === 'Completed' ? target.work_minutes : undefined,
    }, sameGarment: others.map(row => row.id),
    members: members.map(({ id, department, step_no }) => ({ id, department, step_no }))
      .sort((a, b) => compareIds(String(a.id), String(b.id))),
    baseline: [], updates: [], autoCompleted: [], reset: [], checkBagItems: false, bagExempt: false,
  }
  const earlier = steps.filter(row => row.step_no < plan.target.step_no)
  const later = steps.filter(row => row.step_no > plan.target.step_no)
  const cancelled = earlier.find(row => row.status === 'Cancelled')
  const completed = later.find(row => row.status === 'Completed')
  if (cancelled || completed) {
    plan.blocked = {
      ticketId: plan.target.id, laundryItemId: plan.target.laundry_item_id,
      blockedByDepartment: (cancelled ?? completed)!.department,
      reason: cancelled ? 'earlier_cancelled' : 'later_completed',
    }
    return plan
  }

  const autoCompleted = earlier.filter(row => row.status === 'Pending' || row.status === 'In Progress')
  const reset = later.filter(row => row.status === 'In Progress')
  const notes = (row: RouteTicket, action: string) => [row.notes, `${action} ${timestamp} ${request.scannedBy}: ${request.department} scan`]
    .filter(Boolean).join('\n')
  for (const row of autoCompleted) {
    plan.updates.push({ keyValue: row.id, patch: {
      status: 'Completed', completed_at: timestamp,
      ...(!hasStartedAt(row.started_at) ? { started_at: timestamp } : {}),
      updated_by: request.scannedBy, notes: notes(row, 'auto-complete'),
    } })
  }
  for (const row of reset) {
    plan.updates.push({ keyValue: row.id, patch: {
      status: 'Pending', started_at: '', started_by: '', completed_at: '',
      updated_by: request.scannedBy, notes: notes(row, 'reset'),
    } })
  }
  const change = (row: RouteTicket): Change => ({
    ticketId: row.id, department: row.department, laundryItemId: row.laundry_item_id,
  })
  plan.autoCompleted = autoCompleted.map(change)
  plan.reset = reset.map(change)
  plan.baseline = [plan.target, ...autoCompleted, ...reset].map(({ id, status, started_at, completed_at, updated_at }) =>
    ({ id, status, started_at, completed_at, updated_at }))
  plan.checkBagItems = [plan.target, ...autoCompleted, ...reset].some(row => row.department !== 'Packaging')
    || reset.some(row => row.department === 'Packaging')
  plan.bagExempt = request.department === 'Packaging' && reset.length === 0
  return plan
}
