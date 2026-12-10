import { bodyWithSessionActor, requireStaffDepartment, requireStaffId } from '../../shared/http/session-actor.js'
import { z } from 'zod'
import {
  jobTicketApiContract,
  jobTicketResponseSchema,
  jobTicketDepartmentSchema,
  jobTicketAdvanceResponseSchema,
  jobTicketStartOrderResponseSchema,
} from '../../../contracts/job-tickets/job-ticket-api.schema.js'
import { jobTicketsRowSchema } from '../../sheets/JobTickets/JobTickets.db-contract.js'
import { getJobTicketsRepository } from '../../sheets/JobTickets/JobTickets.repository.js'
import type { ApiRowFromFieldMap } from '../../shared/repositories/base.repository.js'
import { BaseCrudService } from '../../shared/services/base-crud.service.js'
import { createCrudRoutes } from '../../shared/http/crud-routes.js'
import { withStockTakeFreezeGuard } from '../../shared/services/stock-take-freeze.js'
import { ApiError } from '../../shared/http/api-error.js'
import { ApiHandler, type ApiHandlerRequest } from '../../shared/http/api-handler.js'
import type { GatewayModuleRoutes } from '../../shared/http/gateway.types.js'
import { ok, type ApiResult } from '../../shared/http/response.js'
import { JobTicketAdvanceService } from './job-ticket-advance.service.js'
import { JobTicketCompleteService, type JobTicketCompleteOrderResponse, type JobTicketCompleteOrdersResponse } from './job-ticket-complete.service.js'
import { JobTicketReopenService, type JobTicketReopenResponse } from './job-ticket-reopen.service.js'
import { JobTicketStartService } from './job-ticket-start.service.js'
import { JobTicketDepartmentWorkService } from './job-ticket-department-work.service.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import { jobTicketFieldMap } from './job-ticket.field-map.js'
import { getCustomerLabelLookup } from '../../shared/customers/customer-label-lookup.js'

export { jobTicketFieldMap } from './job-ticket.field-map.js'

type JobTicketDbRow = z.infer<typeof jobTicketsRowSchema>

type JobTicketApiRow = ApiRowFromFieldMap<JobTicketDbRow, typeof jobTicketFieldMap>
type JobTicketListQuery = z.infer<typeof jobTicketApiContract.query.list>
type JobTicketUpdate = z.infer<typeof jobTicketApiContract.request.update>
type JobTicketResponse = z.infer<typeof jobTicketResponseSchema>
type JobTicketStartOrderResponse = z.infer<typeof jobTicketStartOrderResponseSchema>
type JobTicketAdvanceResponse = z.infer<typeof jobTicketAdvanceResponseSchema>

class JobTicketService extends BaseCrudService<
  JobTicketApiRow,
  JobTicketListQuery,
  never,
  JobTicketUpdate,
  JobTicketResponse,
  JobTicketResponse,
  never,
  JobTicketResponse,
  JobTicketDbRow,
  typeof jobTicketFieldMap
> {
  override async list(query: unknown) {
    const result = await super.list(query)
    if (result.items.length === 0) return { ...result, items: [] }
    const labels = await getCustomerLabelLookup()
    return { ...result, items: result.items.map(ticket => ({ ...ticket, ...labels(ticket.customerId) })) }
  }
}

export const jobTicketService = new JobTicketService({
  repository: getJobTicketsRepository,
  api: { ...jobTicketApiContract, response: { ...jobTicketApiContract.response, list: jobTicketResponseSchema } },
  searchFields: ['id', 'orderId', 'laundryItemId', 'orderName'],
  fieldMap: jobTicketFieldMap,
  transformer: {
    request: (request) => {
      if (request.operation !== 'update') return request
      const patch = request.data as Partial<JobTicketDbRow>
      return { ...request, data: { ...patch,
        ...(patch.status === 'Completed' ? { scanned_by: patch.updated_by } : {}),
      } }
    },
  },
})

export const jobTicketReopenService = new JobTicketReopenService()
export const jobTicketCompleteService = new JobTicketCompleteService()
export const jobTicketStartService = new JobTicketStartService()
export const jobTicketAdvanceService = new JobTicketAdvanceService()

export const jobTicketDepartmentWorkService = new JobTicketDepartmentWorkService()

const crudRoutes = createCrudRoutes(jobTicketService, jobTicketApiContract, { update: ['updatedBy'] }, {
  update: (write, req) => withStockTakeFreezeGuard(async () => {
    if (req.staff?.role !== 'admin') {
      const ticket = await jobTicketService.getById(req.params.id!)
      requireStaffDepartment(req.staff, ticket.department)
    }
    return write()
  }),
})

const departmentInput = z.object({ department: jobTicketDepartmentSchema })

function requireRequestedDepartment(req: ApiHandlerRequest): void {
  if (!req.staff) throw ApiError.unauthorized()
  if (req.staff.role === 'admin') return
  const { department } = parseOrThrow(departmentInput, req.body)
  requireStaffDepartment(req.staff, department)
}

export const jobTicketRoutes: GatewayModuleRoutes = {
  collection: crudRoutes.collection,
  item: new ApiHandler({
    GET: async (req) => {
      if (req.params.id === 'department-work') return ok(await jobTicketDepartmentWorkService.list(req.query))
      return crudRoutes.item!.handleRequest(req)
    },
    PATCH: async (req) => crudRoutes.item!.handleRequest(req),
    POST: async (req): Promise<ApiResult<JobTicketStartOrderResponse | JobTicketAdvanceResponse | JobTicketCompleteOrderResponse | JobTicketCompleteOrdersResponse | JobTicketReopenResponse>> => {
      if (req.params.id === 'reopen') {
        if (req.staff?.role !== 'admin') throw ApiError.forbidden()
        const actor = req.staff.staffId
        const response = await withStockTakeFreezeGuard(() => jobTicketReopenService.reopen(req.body, actor))
        return { status: response.kind === 'completed' ? 200 : response.certainty === 'rejected' ? 502 : 500, body: response }
      }
      if (req.params.id === 'complete-order' || req.params.id === 'complete-orders') {
        const actor = requireStaffId(req)
        requireRequestedDepartment(req)
        const response = req.params.id === 'complete-order'
          ? await withStockTakeFreezeGuard(() => jobTicketCompleteService.completeOrder(req.body, actor))
          : await withStockTakeFreezeGuard(() => jobTicketCompleteService.completeOrders(req.body, actor))
        return { status: response.kind === 'completed' ? 200 : response.certainty === 'rejected' ? 502 : 500, body: response }
      }
      if (req.params.id === 'start-order') {
        requireRequestedDepartment(req)
        const payload = bodyWithSessionActor(req, 'scannedBy')
        const response = await withStockTakeFreezeGuard(() => jobTicketStartService.startOrder(payload))
        return { status: response.kind === 'completed' ? 200 : response.certainty === 'rejected' ? 502 : 500, body: response }
      }
      if (req.params.id === 'advance') {
        requireRequestedDepartment(req)
        const payload = bodyWithSessionActor(req, 'scannedBy')
        const response = await withStockTakeFreezeGuard(() => jobTicketAdvanceService.advance(payload))
        return { status: response.kind === 'completed' ? 200 : response.certainty === 'rejected' ? 502 : 500, body: response }
      }
      throw ApiError.notFound('Route not found')
    },
  }),
}
