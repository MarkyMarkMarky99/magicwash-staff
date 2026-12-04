import type { z } from 'zod'
import {
  jobTicketStartOrderRequestSchema,
  jobTicketStartOrderResponseSchema,
} from '../../../contracts/job-tickets/job-ticket-api.schema.js'
import { usesDepartmentRouteSync } from '../../../shared/job-tickets/department-work.js'
import { routeTag } from './job-ticket-route-plan.js'
import { jobTicketsRowSchema } from '../../sheets/JobTickets/JobTickets.db-contract.js'
import { getJobTicketsRepository } from '../../sheets/JobTickets/JobTickets.repository.js'
import { parseOrThrow } from '../../shared/http/validate.js'

import { JobTicketTransitionService, type JobTicketAdvanceRepository, type JobTicketTransitionServiceOptions } from './job-ticket-transition.service.js'

type JobTicketDbRow = z.infer<typeof jobTicketsRowSchema>
export type JobTicketStartOrderResponse = z.infer<typeof jobTicketStartOrderResponseSchema>

export type JobTicketStartRepository = JobTicketAdvanceRepository

export interface JobTicketStartServiceOptions {
  repository?: () => JobTicketStartRepository
  bagItemsRepository?: JobTicketTransitionServiceOptions['bagItemsRepository']
  now?: () => Date
}

export class JobTicketStartService {
  private readonly repository: () => JobTicketStartRepository
  private readonly bagItemsRepository: JobTicketStartServiceOptions['bagItemsRepository']
  private readonly now: () => Date

  constructor(input: JobTicketStartServiceOptions = {}) {
    this.repository = input.repository ?? getJobTicketsRepository
    this.bagItemsRepository = input.bagItemsRepository
    this.now = input.now ?? (() => new Date())
  }

  async startOrder(payload: unknown): Promise<JobTicketStartOrderResponse> {
    const request = parseOrThrow(jobTicketStartOrderRequestSchema, payload)
    const repository = this.repository()
    const routeSync = usesDepartmentRouteSync(request.department)
    const tickets = (routeSync ? await repository.readFresh() : await repository.read({ where: { order_id: request.orderId } }))
      .filter(ticket => ticket.deleted_at == null || ticket.deleted_at === '')
    const pending = tickets.filter(ticket => String(ticket.order_id) === request.orderId
      && ticket.department === request.department && ticket.status === 'Pending')
    const hasTag = (ticket: Partial<JobTicketDbRow>) => routeSync ? !!routeTag(ticket.laundry_item_id) : !!ticket.laundry_item_id
    const skippedWithoutTag = pending.filter(ticket => !hasTag(ticket)).length
    const result = await new JobTicketTransitionService({ repository: () => repository, now: this.now, bagItemsRepository: this.bagItemsRepository }).transition({
      department: request.department, targetStatus: 'In Progress', allowedSourceStatuses: ['Pending'],
      scannedBy: request.scannedBy,
      tickets: pending.filter(ticket => hasTag(ticket) && ticket.id && typeof ticket.step_no === 'number')
        .map(ticket => ({ ticketId: ticket.id, orderId: request.orderId })),
    }, tickets, { routeSync })
    const blocked = result.blocked.map(entry => ({ ...entry, laundryItemId: entry.laundryItemId! }))
    if (result.kind === 'write_failed') return { kind: 'write_failed', certainty: result.certainty, blocked, skippedWithoutTag }
    const advanced = result.advanced.map(entry => ({ ticketId: entry.ticketId, laundryItemId: entry.laundryItemId!,
      status: 'In Progress' as const, startedAt: entry.startedAt, startedBy: entry.startedBy }))
    const tagById = new Map(pending.map(ticket => [ticket.id, routeTag(ticket.laundry_item_id)]))
    const changedGarments = new Set(result.skipped.filter(entry => entry.reason === 'status_changed')
      .map(entry => tagById.get(entry.ticketId) ?? entry.ticketId))
    return { kind: 'completed', advanced, blocked, skippedWithoutTag, autoCompleted: result.autoCompleted, reset: result.reset,
      skippedSameGarment: result.skipped.filter(entry => entry.reason === 'same_garment').length,
      skippedStatusChanged: changedGarments.size }
  }
}
