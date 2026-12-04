import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { jobTicketDepartmentSchema, jobTicketAdvanceResponseSchema } from '../../../contracts/job-tickets/job-ticket-api.schema.js'
import { getBagItemsRepository } from '../../sheets/BagItems/BagItems.repository.js'
import { jobTicketsRowSchema } from '../../sheets/JobTickets/JobTickets.db-contract.js'
import { getJobTicketsRepository } from '../../sheets/JobTickets/JobTickets.repository.js'
import { workTransactionsRowSchema } from '../../sheets/WorkTransactions/WorkTransactions.db-contract.js'
import { getWorkTransactionsRepository } from '../../sheets/WorkTransactions/WorkTransactions.repository.js'
import type { ReadQueryDTO } from '../../shared/dtos/read-query.dto.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import type { GVizQueryBuilder } from '../../shared/repositories/utils/gviz-query.builder.js'
import type { SheetRowUpdate } from '../../shared/repositories/sheet-repository.contract.js'
import { classifySheetWriteFailure } from '../../shared/repositories/write-failure.js'
import { formatBangkokTimestamp } from '../../shared/utils/bangkok-timestamp.js'
import { generateShortId } from '../../shared/utils/id.js'
import { findEarlierDepartment } from './job-ticket-gating.js'
import { buildRoutePlan, isRouteTicket, normalizeRouteSnapshot, routeEligible, routeKey, routeTag, type RouteTicket } from './job-ticket-route-plan.js'
import { hasStartedAt } from './job-ticket-started-at.js'

type JobTicketDbRow = z.infer<typeof jobTicketsRowSchema>
type WorkTransactionsDbRow = z.infer<typeof workTransactionsRowSchema>
export type JobTicketAdvanceResponse = z.infer<typeof jobTicketAdvanceResponseSchema>

export interface JobTicketAdvanceRepository {
  read(query?: ReadQueryDTO<Partial<JobTicketDbRow>>): Promise<Array<Partial<JobTicketDbRow>>>
  readFresh(): Promise<Array<Partial<JobTicketDbRow>>>
  readRaw(query: string): Promise<Array<Partial<JobTicketDbRow>>>
  queryBuilder(): GVizQueryBuilder
  updateMany(updates: ReadonlyArray<SheetRowUpdate<JobTicketDbRow>>): Promise<unknown>
}

export interface WorkTransactionAppender {
  batchAppend(rows: Array<Partial<WorkTransactionsDbRow>>): Promise<unknown>
}

export interface JobTicketTransitionServiceOptions {
  repository?: () => JobTicketAdvanceRepository
  workTransactionRepository?: () => WorkTransactionAppender
  bagItemsRepository?: () => Pick<ReturnType<typeof getBagItemsRepository>, 'readFresh'>
  now?: () => Date
}

const transitionRequestSchema = z.object({
  department: jobTicketDepartmentSchema,
  tickets: z.array(z.object({ ticketId: z.string().trim().min(1), orderId: z.string().trim().min(1),
    observedStatus: z.enum(['Pending', 'In Progress']).optional() })),
  targetStatus: z.enum(['In Progress', 'Completed']),
  allowedSourceStatuses: z.array(z.enum(['Pending', 'In Progress'])).min(1),
  scannedBy: z.string().trim().min(1),
})

export type TransitionRequest = z.infer<typeof transitionRequestSchema>

export class JobTicketTransitionService {
  private readonly repository: () => JobTicketAdvanceRepository
  private readonly workTransactionRepository: () => WorkTransactionAppender
  private readonly bagItemsRepository: NonNullable<JobTicketTransitionServiceOptions['bagItemsRepository']>
  private readonly now: () => Date

  constructor(input: JobTicketTransitionServiceOptions = {}) {
    this.repository = input.repository ?? getJobTicketsRepository
    this.workTransactionRepository = input.workTransactionRepository ?? getWorkTransactionsRepository
    this.bagItemsRepository = input.bagItemsRepository ?? getBagItemsRepository
    this.now = input.now ?? (() => new Date())
  }

  async transition(
    payload: unknown,
    alreadyRead?: readonly Partial<JobTicketDbRow>[],
    options: { skipGating?: boolean; skipScores?: boolean; routeSync?: boolean } = {},
  ): Promise<JobTicketAdvanceResponse> {
    const request = parseOrThrow(transitionRequestSchema, payload)
    const seen = new Set<string>()
    const requested = request.tickets.filter(ticket => {
      if (seen.has(ticket.ticketId)) return false
      seen.add(ticket.ticketId)
      return true
    })
    const repository = this.repository()
    const orderIds = new Set(requested.map(entry => entry.orderId))
    const groupOrders = (rows: readonly Partial<JobTicketDbRow>[]) => {
      const orders = new Map([...orderIds].map(orderId => [orderId, [] as Array<Partial<JobTicketDbRow>>]))
      for (const ticket of rows) {
        if (!ticket.deleted_at) orders.get(String(ticket.order_id ?? ''))?.push(ticket)
      }
      return orders
    }
    const orders = options.routeSync
      ? groupOrders(normalizeRouteSnapshot(alreadyRead ?? await repository.readFresh(), orderIds))
      : alreadyRead === undefined ? await this.readOrderTickets(repository, requested) : groupOrders(alreadyRead)
    const blocked: Extract<JobTicketAdvanceResponse, { kind: 'completed' }>['blocked'] = []
    const skipped: Extract<JobTicketAdvanceResponse, { kind: 'completed' }>['skipped'] = []
    const advanced: Extract<JobTicketAdvanceResponse, { kind: 'completed' }>['advanced'] = []
    const autoCompleted: Extract<JobTicketAdvanceResponse, { kind: 'completed' }>['autoCompleted'] = []
    const reset: typeof autoCompleted = []
    const updates: SheetRowUpdate<JobTicketDbRow>[] = []
    const completed: Array<{ ticketId: string; workMinutes: JobTicketDbRow['work_minutes'] | undefined }> = []
    const timestamp = formatBangkokTimestamp(this.now())

    const planRoutes = (snapshot: typeof orders, reportSkips: boolean) => {
      const groups = new Map<string, RouteTicket[]>()
      for (const entry of requested) {
        const ticket = snapshot.get(entry.orderId)?.find(row => row.id === entry.ticketId)
        if (!ticket || ticket.department !== request.department || !isRouteTicket(ticket)) continue
        if (!routeEligible(ticket, entry, request)) {
          if (reportSkips) skipped.push({ ticketId: entry.ticketId,
            reason: ticket.status === 'Completed' ? 'already_completed' : 'status_changed' })
          continue
        }
        const key = routeKey(entry.orderId, ticket.laundry_item_id)
        const group = groups.get(key) ?? []
        group.push(ticket)
        groups.set(key, group)
      }
      return new Map([...groups].map(([key, group]) => [
        key, buildRoutePlan(group, snapshot.get(group[0]!.order_id)!, request, timestamp),
      ]))
    }

    for (const entry of requested) {
      const orderTickets = orders.get(entry.orderId) ?? []
      const ticket = orderTickets.find(row => row.id === entry.ticketId)
      if (!ticket || ticket.department !== request.department || (!options.skipGating && typeof ticket.step_no !== 'number')) {
        skipped.push({ ticketId: entry.ticketId, reason: 'not_found' })
        continue
      }
      if (options.routeSync && isRouteTicket(ticket)) continue
      if (!request.allowedSourceStatuses.includes(ticket.status as 'Pending' | 'In Progress')) {
        skipped.push({ ticketId: entry.ticketId, reason: 'status_changed' })
        continue
      }
      const blocker = options.skipGating ? null : findEarlierDepartment(ticket, orderTickets)
      if (blocker !== undefined && blocker !== null) {
        blocked.push({ ticketId: entry.ticketId, laundryItemId: ticket.laundry_item_id ?? null, blockedByDepartment: blocker, reason: 'earlier_unfinished' })
        continue
      }
      advanceTarget(ticket, entry.ticketId)
    }

    function advanceTarget(ticket: Partial<JobTicketDbRow>, ticketId: string): void {
      const status = request.targetStatus
      const startedAt = hasStartedAt(ticket.started_at) ? ticket.started_at! : timestamp
      const completedAt = status === 'Completed' ? timestamp : ticket.completed_at ?? null
      updates.push({ keyValue: ticketId, patch: {
        status, ...(hasStartedAt(ticket.started_at) ? {} : { started_at: startedAt,
          ...(!ticket.started_by ? { started_by: request.scannedBy } : {}) }),
        ...(status === 'Completed' ? { completed_at: completedAt, scanned_by: request.scannedBy } : {}),
        updated_by: request.scannedBy,
      } })
      if (status === 'Completed') completed.push({ ticketId, workMinutes: ticket.work_minutes })
      advanced.push({ ticketId, laundryItemId: ticket.laundry_item_id ?? null, status, startedAt,
        startedBy: ticket.started_by || (hasStartedAt(ticket.started_at) ? null : request.scannedBy), completedAt })
    }

    if (options.routeSync) {
      const plans = planRoutes(orders, true)
      if ([...plans.values()].some(plan => plan.reset.length)) {
        const current = planRoutes(groupOrders(normalizeRouteSnapshot(await repository.readFresh(), orderIds)), false)
        for (const [key, plan] of plans) {
          if (isDeepStrictEqual(plan, current.get(key))) continue
          plans.delete(key)
          for (const ticketId of [plan.target.id, ...plan.sameGarment]) skipped.push({ ticketId, reason: 'status_changed' })
        }
      }
      const bagged = new Set<string>()
      if ([...plans.values()].some(plan => plan.checkBagItems)) {
        for (const row of await this.bagItemsRepository().readFresh()) {
          const orderId = String(row.order_id ?? '')
          const tag = routeTag(row.laundry_item_id)
          if (tag && orderIds.has(orderId)) bagged.add(routeKey(orderId, tag))
        }
      }
      for (const [key, plan] of plans) {
        for (const ticketId of plan.sameGarment) skipped.push({ ticketId, reason: 'same_garment' })
        if (plan.blocked) blocked.push(plan.blocked)
        else if (plan.checkBagItems && !plan.bagExempt && bagged.has(key)) {
          blocked.push({ ticketId: plan.target.id, laundryItemId: plan.target.laundry_item_id,
            blockedByDepartment: 'Packaging', reason: 'bagged' })
        } else {
          advanceTarget(plan.target, plan.target.id)
          updates.push(...plan.updates)
          autoCompleted.push(...plan.autoCompleted)
          reset.push(...plan.reset)
        }
      }
    }

    if (updates.length === 0) return { kind: 'completed', advanced, blocked, skipped, autoCompleted, reset, scoreFailed: 0 }
    try {
      await repository.updateMany(updates)
    } catch (error) {
      return { kind: 'write_failed', certainty: classifySheetWriteFailure(error).certainty, blocked, skipped }
    }
    const scoreFailed = options.skipScores ? 0 : await this.appendScores(completed, request.scannedBy)
    return { kind: 'completed', advanced, blocked, skipped, autoCompleted, reset, scoreFailed }
  }

  private async readOrderTickets(
    repository: JobTicketAdvanceRepository,
    requested: ReadonlyArray<{ ticketId: string; orderId: string }>,
  ): Promise<Map<string, Array<Partial<JobTicketDbRow>>>> {
    const live = (ticket: Partial<JobTicketDbRow>) => ticket.deleted_at == null || ticket.deleted_at === ''
    const orderIds = new Set(requested.map(ticket => ticket.orderId))
    const q = repository.queryBuilder()
    const statuses = ['Pending', 'In Progress', 'Cancelled']
      .map(status => `${q.col('status')} = ${q.lit('status', status)}`).join(' or ')
    const ids = [...orderIds]
    const queries: string[] = []
    for (let index = 0; index < ids.length; index += 50) {
      const orders = ids.slice(index, index + 50)
        .map(id => `${q.col('order_id')} = ${q.lit('order_id', id)}`).join(' or ')
      queries.push(`select * where (${statuses}) and (${orders})`)
    }
    const unfinished = (await Promise.all(queries.map(query => repository.readRaw(query)))).flat()
    const orders = new Map([...orderIds].map(orderId => [orderId, [] as Array<Partial<JobTicketDbRow>>]))
    for (const ticket of unfinished) {
      // GViz can type a numeric-looking order id as a number.
      const orderId = ticket.order_id == null ? '' : String(ticket.order_id)
      if (live(ticket) && orderIds.has(orderId)) orders.get(orderId)!.push(ticket)
    }
    // A requested ticket outside these reads was completed or never existed; read its order in full
    // so the skip reason stays exact.
    const missing = new Set(requested
      .filter(entry => !orders.get(entry.orderId)!.some(ticket => ticket.id === entry.ticketId))
      .map(entry => entry.orderId))
    await Promise.all([...missing].map(async orderId => {
      orders.set(orderId, (await repository.read({ where: { order_id: orderId } }))
        .filter(ticket => live(ticket) && String(ticket.order_id ?? '') === orderId))
    }))
    return orders
  }

  private async appendScores(completed: Array<{ ticketId: string; workMinutes: JobTicketDbRow['work_minutes'] | undefined }>, actor: string): Promise<number> {
    const earnRows: Array<Partial<WorkTransactionsDbRow>> = []
    let scoreFailed = 0
    for (const ticket of completed) {
      if (typeof ticket.workMinutes !== 'number' || !Number.isFinite(ticket.workMinutes)) continue
      earnRows.push({
        id: generateShortId(), job_ticket_id: ticket.ticketId, type: 'EARN',
        minutes: ticket.workMinutes, notes: null, created_by: actor,
      })
    }
    if (earnRows.length > 0) {
      try {
        await this.workTransactionRepository().batchAppend(earnRows)
      } catch (error) {
        console.error('Failed to append WorkTransactions', error)
        scoreFailed += earnRows.length
      }
    }
    return scoreFailed
  }
}
