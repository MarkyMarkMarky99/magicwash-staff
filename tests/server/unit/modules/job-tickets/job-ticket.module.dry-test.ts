import assert from 'node:assert/strict'
import { getCustomersRepository } from '../../../../../server/sheets/Customers/Customers.repository.js'
import { invalidateCustomerLabelCache } from '../../../../../server/shared/customers/customer-label-lookup.js'
import { getJobTicketsRepository } from '../../../../../server/sheets/JobTickets/JobTickets.repository.js'
import { jobTicketListItemResponseSchema } from '../../../../../contracts/job-tickets/job-ticket-api.schema.js'
import { stubClearStockTake } from '../../stock-take-freeze.fixture.js'

stubClearStockTake()
import type { ApiHandlerRequest } from '../../../../../server/shared/http/api-handler.js'
import {
  jobTicketFieldMap,
  jobTicketDepartmentWorkService,
  jobTicketService,
  jobTicketCompleteService,
  jobTicketReopenService,
  jobTicketAdvanceService,
  jobTicketRoutes,
  jobTicketStartService,
} from '../../../../../server/modules/job-tickets/job-ticket.module.js'
import { routeRegistry } from '../../../../../server/api/route-registry.js'

assert.deepEqual(jobTicketFieldMap, {
  id: 'id', order_id: 'orderId', laundry_item_id: 'laundryItemId', scope: 'scope',
  task_code: 'taskCode', department: 'department', step_no: 'stepNo',
  customer_id: 'customerId', order_name: 'orderName', due_date: 'dueDate',
  special_instructions: 'specialInstructions', notes: 'notes', status: 'status',
  started_at: 'startedAt', completed_at: 'completedAt', scanned_by: 'scannedBy',
  photo_evidence_url: 'photoEvidenceUrl', created_at: 'createdAt', created_by: 'createdBy',
  updated_at: 'updatedAt', updated_by: 'updatedBy', deleted_at: 'deletedAt', deleted_by: 'deletedBy', work_minutes: 'workMinutes', started_by: 'startedBy',
  item_id: 'itemId',
})
assert.equal(typeof routeRegistry['job-tickets'], 'function')
assert.strictEqual((await routeRegistry['job-tickets']()).collection, jobTicketRoutes.collection)
assert.strictEqual((await routeRegistry['job-tickets']()).item, jobTicketRoutes.item)

function request(id: string): ApiHandlerRequest {
  return {
    method: 'POST', query: {}, body: {
      laundryItemId: 'tag-1', department: 'Washing', scannedBy: 'staff-1',
    }, headers: {}, staff: { staffId: 'session-staff', email: 'staff@test', name: 'Staff', role: 'staff' as const, departments: [] }, params: { id },
  }
}

const startMethods = jobTicketStartService as unknown as {
  startOrder: (payload: unknown) => Promise<unknown>
}
const originalStart = startMethods.startOrder
const advanceMethods = jobTicketAdvanceService as unknown as { advance: (payload: unknown) => Promise<unknown> }
const originalAdvance = advanceMethods.advance
const originalReopen = jobTicketReopenService.reopen
const originalComplete = jobTicketCompleteService.completeOrder
const originalCompleteOrders = jobTicketCompleteService.completeOrders
const originalDepartmentWork = jobTicketDepartmentWorkService.list
const originalGetById = jobTicketService.getById
const originalUpdate = jobTicketService.update
let completeCalls = 0
jobTicketCompleteService.completeOrder = async (payload, actor) => {
  completeCalls += 1
  assert.deepEqual(payload, { orderId: '123', department: 'Packaging', scannedBy: 'forged' })
  assert.equal(actor, 'admin-id')
  return { kind: 'completed', completed: [], scannedBy: actor }
}
try {
  let departmentCalls = 0
  jobTicketDepartmentWorkService.list = async query => {
    departmentCalls += 1
    assert.deepEqual(query, { department: 'Washing', id: 'department-work' })
    return []
  }
  const departmentResult = await jobTicketRoutes.item!.handleRequest({ ...request('department-work'), method: 'GET', query: { department: 'Washing', id: 'department-work' } })
  assert.equal(departmentResult.status, 200)
  assert.deepEqual((departmentResult.body as { data: unknown }).data, [])
  assert.equal(departmentCalls, 1)
  let getByIdCalls = 0
  jobTicketService.getById = async id => {
    getByIdCalls += 1
    assert.equal(id, 'ticket-1')
    return { id } as Awaited<ReturnType<typeof jobTicketService.getById>>
  }
  const detailResult = await jobTicketRoutes.item!.handleRequest({ ...request('ticket-1'), method: 'GET' })
  assert.equal(detailResult.status, 200)
  assert.deepEqual((detailResult.body as { data: unknown }).data, { id: 'ticket-1' })
  assert.equal(getByIdCalls, 1)
  assert.equal(departmentCalls, 1)
  const completeRequest = { ...request('complete-order'), body: { orderId: '123', department: 'Packaging', scannedBy: 'forged' } }
  assert.equal((await jobTicketRoutes.item!.handleRequest(completeRequest)).status, 403)
  assert.equal((await jobTicketRoutes.item!.handleRequest({ ...completeRequest,
    staff: { staffId: 'staff-id', role: 'staff', email: 'staff@example.com', name: 'Staff', departments: [] } })).status, 403)
  assert.equal(completeCalls, 0, 'Workers without the department cannot write')
  const adminRequest = { ...completeRequest, staff: { staffId: 'admin-id', role: 'admin' as const, email: 'admin@example.com', name: 'Admin', departments: [] } }
  assert.equal((await jobTicketRoutes.item!.handleRequest(adminRequest)).status, 200)
  assert.equal(completeCalls, 1)
  const packer = { ...completeRequest.staff!, departments: ['Packaging' as const] }
  jobTicketCompleteService.completeOrder = async (payload, actor) => {
    assert.deepEqual(payload, completeRequest.body)
    assert.equal(actor, 'session-staff')
    return { kind: 'completed', completed: [], scannedBy: actor }
  }
  assert.equal((await jobTicketRoutes.item!.handleRequest({ ...completeRequest, staff: packer })).status, 200)
  assert.equal((await jobTicketRoutes.item!.handleRequest({ ...completeRequest, staff: { ...packer, departments: ['Washing'] } })).status, 403)

  // PATCH uses the stored department even if the request supplies a different one.
  jobTicketService.getById = async id => ({ id, department: 'Packaging' }) as Awaited<ReturnType<typeof originalGetById>>
  let patches = 0
  jobTicketService.update = async (id, body) => {
    patches++
    assert.equal(id, 'ticket-1')
    assert.equal((body as { updatedBy: string }).updatedBy, patches === 1 ? 'session-staff' : 'admin-id')
    return { id, department: 'Packaging' } as Awaited<ReturnType<typeof originalUpdate>>
  }
  const patch = { ...request('ticket-1'), method: 'PATCH', body: { status: 'Completed', department: 'Washing' } }
  assert.equal((await jobTicketRoutes.item!.handleRequest({ ...patch, staff: { ...packer, departments: ['Washing'] } })).status, 403)
  assert.equal((await jobTicketRoutes.item!.handleRequest(patch)).status, 403)
  assert.equal(patches, 0)
  assert.equal((await jobTicketRoutes.item!.handleRequest({ ...patch, staff: packer })).status, 200)
  assert.equal((await jobTicketRoutes.item!.handleRequest({ ...patch, staff: adminRequest.staff })).status, 200)
  for (const [certainty, status] of [['rejected', 502], ['unknown', 500]] as const) {
    jobTicketCompleteService.completeOrder = async () => ({ kind: 'write_failed', certainty })
    assert.equal((await jobTicketRoutes.item!.handleRequest(adminRequest)).status, status)
  }

  const batchBody = { department: 'Packaging', orderIds: ['123', '456'] }
  const batchRequest = { ...adminRequest, params: { id: 'complete-orders' }, body: batchBody }
  for (const orderIds of [['123', '123'], Array.from({ length: 201 }, (_, index) => String(index))]) {
    assert.equal((await jobTicketRoutes.item!.handleRequest({ ...batchRequest, body: { ...batchBody, orderIds } })).status, 422)
  }
  const batchResponse = { kind: 'completed' as const, scannedBy: 'admin-id',
    results: batchBody.orderIds.map(orderId => ({ orderId, completed: [] })) }
  jobTicketCompleteService.completeOrders = async (payload, actor) => {
    assert.deepEqual(payload, batchBody)
    assert.equal(actor, 'admin-id')
    return batchResponse
  }
  assert.deepEqual(await jobTicketRoutes.item!.handleRequest(batchRequest), { status: 200, body: batchResponse })
  assert.equal((await jobTicketRoutes.item!.handleRequest({ ...batchRequest, staff: completeRequest.staff })).status, 403)
  jobTicketCompleteService.completeOrders = async (_payload, actor) => ({ ...batchResponse, scannedBy: actor })
  assert.deepEqual(await jobTicketRoutes.item!.handleRequest({ ...batchRequest, staff: packer }),
    { status: 200, body: { ...batchResponse, scannedBy: 'session-staff' } })
  for (const [certainty, status] of [['rejected', 502], ['unknown', 500]] as const) {
    const body = { kind: 'write_failed' as const, certainty }
    jobTicketCompleteService.completeOrders = async () => body
    assert.deepEqual(await jobTicketRoutes.item!.handleRequest(batchRequest), { status, body })
  }

  for (const endpoint of ['complete-order', 'complete-orders', 'reopen']) {
    let calls = 0
    const respond = async (_payload: unknown, actor: string) => {
      calls++
      assert.equal(actor, 'AI')
      return { kind: 'completed' as const, completed: [], scannedBy: actor, results: [], voidsWritten: [] }
    }
    jobTicketCompleteService.completeOrder = respond
    jobTicketCompleteService.completeOrders = respond
    jobTicketReopenService.reopen = respond
    const body = endpoint === 'complete-orders' ? { orderIds: ['o1', 'o2'], department: 'Washing' }
      : { orderId: 'o1', department: 'Washing', ticketIds: ['t1'], reason: 'redo' }
    const aiRequest = { ...request(endpoint), body,
      staff: { staffId: 'AI', role: 'staff' as const, name: 'AI', email: 'ai@test', departments: [] } }
    assert.equal((await jobTicketRoutes.item!.handleRequest(aiRequest)).status, 403)
    assert.equal((await jobTicketRoutes.item!.handleRequest({ ...aiRequest, staff: undefined })).status, endpoint === 'reopen' ? 403 : 401)
    assert.equal(calls, 0)
    const scoped = { ...aiRequest, staff: { ...aiRequest.staff, departments: ['Washing' as const] } }
    assert.equal((await jobTicketRoutes.item!.handleRequest(scoped)).status, endpoint === 'reopen' ? 403 : 200)
    assert.equal((await jobTicketRoutes.item!.handleRequest({ ...scoped, staff: { ...scoped.staff, role: 'admin' } })).status, 200)
    assert.equal(calls, endpoint === 'reopen' ? 1 : 2)
  }
  for (const [certainty, status] of [['rejected', 502], ['unknown', 500]] as const) {
    jobTicketReopenService.reopen = async () => ({ kind: 'write_failed', certainty, results: [], voidsWritten: [] })
    assert.equal((await jobTicketRoutes.item!.handleRequest({ ...adminRequest, params: { id: 'reopen' } })).status, status)
  }
  assert.equal((await jobTicketRoutes.item!.handleRequest(request('scan'))).status, 404)

  startMethods.startOrder = async () => ({ kind: 'completed', advanced: [], blocked: [], skippedWithoutTag: 0, autoCompleted: [], reset: [], skippedSameGarment: 0, skippedStatusChanged: 0 })
  const worker = { ...request('start-order').staff!, departments: ['Washing' as const] }
  const start = { ...request('start-order'), staff: worker }
  const advance = { ...request('advance'), staff: worker }
  for (const action of [start, advance]) {
    assert.equal((await jobTicketRoutes.item!.handleRequest({ ...action, staff: packer })).status, 403)
    assert.equal((await jobTicketRoutes.item!.handleRequest({ ...action, staff: request('ticket-1').staff })).status, 403)
  }
  const started = await jobTicketRoutes.item!.handleRequest(start)
  assert.equal(started.status, 200)
  assert.equal((started.body as { kind: string }).kind, 'completed')
  startMethods.startOrder = async () => ({ kind: 'write_failed', certainty: 'rejected', blocked: [], skippedWithoutTag: 0 })
  assert.equal((await jobTicketRoutes.item!.handleRequest(start)).status, 502)
  startMethods.startOrder = async () => ({ kind: 'write_failed', certainty: 'unknown', blocked: [], skippedWithoutTag: 0 })
  assert.equal((await jobTicketRoutes.item!.handleRequest(start)).status, 500)

  advanceMethods.advance = async () => ({ kind: 'completed', advanced: [], blocked: [], skipped: [], scoreFailed: 0, autoCompleted: [], reset: [] })
  assert.equal((await jobTicketRoutes.item!.handleRequest(advance)).status, 200)
  advanceMethods.advance = async () => ({ kind: 'write_failed', certainty: 'rejected', blocked: [], skipped: [] })
  assert.equal((await jobTicketRoutes.item!.handleRequest(advance)).status, 502)
  advanceMethods.advance = async () => ({ kind: 'write_failed', certainty: 'unknown', blocked: [], skipped: [] })
  assert.equal((await jobTicketRoutes.item!.handleRequest(advance)).status, 500)

  const missing = await jobTicketRoutes.item!.handleRequest(request('other'))
  assert.equal(missing.status, 404)
} finally {
  jobTicketDepartmentWorkService.list = originalDepartmentWork
  jobTicketService.getById = originalGetById
  jobTicketService.update = originalUpdate
  jobTicketReopenService.reopen = originalReopen
  jobTicketCompleteService.completeOrder = originalComplete
  jobTicketCompleteService.completeOrders = originalCompleteOrders
  startMethods.startOrder = originalStart
  advanceMethods.advance = originalAdvance
}

console.log('job-ticket module dry test passed')

process.env.JOB_TICKETS_SPREADSHEET_ID = 'dry-job-tickets'
process.env.CUSTOMERS_SPREADSHEET_ID = 'dry-customers'
const customers = getCustomersRepository()
customers.read = async () => [{ CustomerID: 'customer-1', CustomerName: 'Customer One', CustomerIndex: '42' }]
const tickets = getJobTicketsRepository()
tickets.read = async query => {
  assert.deepEqual(query?.where, { order_id: 'order-1', department: 'Logistics' })
  const bag = {
    id: 'bag-ticket', order_id: 'order-1', customer_id: 'customer-1', department: 'Logistics' as const,
    scope: 'ORDER' as const, laundry_item_id: null, task_code: 'LOG-BAG', step_no: 1, order_name: null,
    due_date: null, special_instructions: null, notes: null, status: 'Pending' as const, started_at: null,
    completed_at: null, scanned_by: null, photo_evidence_url: null, created_at: null, created_by: null,
    updated_at: null, updated_by: null, deleted_at: null, deleted_by: null, work_minutes: null,
    started_by: null, item_id: null,
  }
  return [bag, { ...bag, id: 'missing-customer', customer_id: 'absent' }]
}
const listRequest = { ...request(''), method: 'GET', params: {}, query: { orderId: 'order-1', department: 'Logistics', perPage: '10' } }
const list = await jobTicketRoutes.collection.handleRequest(listRequest)
assert.equal(list.status, 200)
const listBody = list.body as { data: unknown[]; meta: { pagination: unknown } }
assert.deepEqual(listBody.meta.pagination, { page: 1, perPage: 10 })
assert.deepEqual(listBody.data.map(ticket => {
  const { id, customerName, customerIndex } = jobTicketListItemResponseSchema.parse(ticket)
  return [id, customerName, customerIndex]
}), [['bag-ticket', 'Customer One', '42'], ['missing-customer', null, null]])
invalidateCustomerLabelCache()
customers.read = async () => { throw new Error('Customers offline') }
const offline = await jobTicketRoutes.collection.handleRequest(listRequest)
assert.equal(offline.status, 200)
assert.deepEqual((offline.body as typeof listBody).data, listBody.data.map(ticket => ({
  ...(ticket as object), customerName: null, customerIndex: null,
})))
