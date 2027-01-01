import assert from 'node:assert/strict'
import { createAppointmentRoutes } from '../../../../../server/modules/appointments/appointment.routes.js'
import { AppointmentService, type AppointmentSheetDbRow } from '../../../../../server/modules/appointments/appointment.service.js'
import { createAppointmentTransformer } from '../../../../../server/modules/appointments/appointment.transformer.js'
import { appointmentsRowSchema } from '../../../../../server/sheets/Appointments/Appointments.db-contract.js'
import type { ApiHandlerRequest } from '../../../../../server/shared/http/api-handler.js'
import type { StaffMember } from '../../../../../server/shared/auth/staff-list.js'
import { appointmentCreateFixtures } from './appointment-write.fixtures.js'

const fixture = appointmentCreateFixtures[0]!
const row = Object.fromEntries(Object.keys(appointmentsRowSchema.shape).map((key, index) => [key, fixture.expectedRow[index]])) as AppointmentSheetDbRow
let storedDate = '2026-11-01'
let reads = 0
const writes: Partial<AppointmentSheetDbRow>[] = []
const service = new AppointmentService({
  repository: {
    readRaw() { return assert.fail('Unexpected raw read') },
    queryBuilder() { return assert.fail('Unexpected query builder') },
    updateMany() { return assert.fail('Unexpected batch update') },
    read: async () => { reads += 1; return [{ ...row, AppointmentDate: storedDate }] },
    append: async (data) => { writes.push(data); return { ...row, ...data } },
    update: async (_id, data) => { writes.push(data); return { ...row, ...data } },
  },
  transformer: createAppointmentTransformer(),
  generateAppointmentId: () => 'APPT-test',
})
const routes = createAppointmentRoutes(service)
const ai = { staffId: 'AI', name: 'Assistant', email: 'ai@example.com', role: 'staff' as const, departments: [] }
const human = { ...ai, staffId: 'worker' }
function request(method: string, body: unknown, staff: StaffMember = ai): ApiHandlerRequest {
  return { method, body, staff, query: {}, headers: {}, params: { id: 'APPT-test' } }
}
async function create(date: string, slot = '10:00-12:00', staff: StaffMember = ai) {
  return routes.collection.handleRequest(request('POST', {
    ...fixture.frontendRequest, appointmentDate: date, timeSlot: slot, createdBy: 'spoofed',
  }, staff))
}
async function patch(body: Record<string, unknown>, staff: StaffMember = ai) {
  return routes.item!.handleRequest(request('PATCH', { ...body, updatedBy: 'spoofed' }, staff))
}
async function rejected(run: () => ReturnType<typeof create>, message: RegExp) {
  const before = writes.length
  const result = await run()
  assert.equal(result.status, 422, JSON.stringify(result.body))
  assert.match(JSON.stringify(result.body), message)
  assert.equal(writes.length, before, 'Rejected policy must not write')
}

for (const actor of [ai, human, { ...human, staffId: 'AI-worker' }]) {
  for (const date of ['2026-11-16', '2026-11-17', '2020-01-07']) {
    assert.equal((await create(date, '10:00-12:00', actor)).status, 201)
    assert.equal(writes.at(-1)?.CreatedBy, actor.staffId)
    assert.equal((await patch({ appointmentDate: date }, actor)).status, 200)
    assert.equal(writes.at(-1)?.UpdatedBy, actor.staffId)
  }
}
await rejected(() => create('not-a-date'), /YYYY-MM-DD/)
await rejected(() => create('2026-11-18', 'bad-slot'), /Invalid enum/)

const beforeOtherPatches = reads
assert.equal((await patch({ status: 'CANCELLED' })).status, 200)
assert.equal((await patch({ status: 'CANCELLED', appointmentDate: '2020-01-01' })).status, 200)
assert.equal((await patch({ notes: 'No date policy' })).status, 200)
assert.equal((await patch({ timeSlot: '10:00-12:00' })).status, 200)
assert.equal(reads - beforeOtherPatches, 4, 'Other PATCHes only perform the existing service read')
assert.equal((await patch({ appointmentDate: storedDate, notes: 'Unchanged old date' })).status, 200)
storedDate = 'Date(2026,10,1)'
assert.equal((await patch({ appointmentDate: '2026-11-01' })).status, 200, 'Normalize existing GViz date for comparison')

assert.equal((await create('2020-01-07', '10:00-12:00', human)).status, 201)
assert.equal((await patch({ appointmentDate: '2020-01-07' }, human)).status, 200)
assert.equal(writes.at(-1)?.UpdatedBy, 'worker')
assert.equal((await routes.collection.handleRequest({ ...request('POST', fixture.frontendRequest), staff: undefined })).status, 401)
assert.equal((await routes.collection.handleRequest(request('DELETE', {}))).status, 405)
assert.equal((await routes.item!.handleRequest(request('POST', {}))).status, 405)
assert.equal((await routes.collection.handleRequest(request('GET', undefined))).status, 200)
const detail = await routes.item!.handleRequest(request('GET', undefined))
assert.equal(detail.status, 200)
assert.equal((detail.body as { data: { routeOrder: number | null } }).data.routeOrder, null)

for (const status of ['COMPLETED', 'CANCELLED', 'NO_SHOW'] as const) {
  row.Status = status
  for (const actor of [ai, human]) {
    assert.equal((await patch({ deliveryOrderIds: [] }, actor)).status, 200)
    assert.equal(writes.at(-1)?.DeliveryOrderID, '')
  }
}
console.log('appointment routes shared policy dry test passed')
