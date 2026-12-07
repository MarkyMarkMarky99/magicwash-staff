import assert from 'node:assert/strict'
import type { VercelRequest } from '@vercel/node'
import { apiSuccessSchema } from '../../../../contracts/shared/api.schema.js'
import { staffSecretaryStatusSchema } from '../../../../contracts/staff/staff-api.schema.js'
import { StaffService } from '../../../../server/modules/staff/staff.service.js'
import { ApiGateway } from '../../../../server/shared/http/api-gateway.js'
import type { SheetsApiValues } from '../../../../server/shared/repositories/sheets-api.client.js'

process.env.STAFF_SPREADSHEET_ID = 'dry-staff'
process.env.AI_SERVICE_KEY = 'main-key'
process.env.SECRETARY_PROXY_KEY = 'secretary-key'
const { createStaffRoutes } = await import('../../../../server/modules/staff/staff.module.js')

const header = ['Email', 'Name', 'Role', 'Active', 'StaffId', 'Phone', 'Address', 'Position', 'StartDate']
const owner = ['owner@example.com', 'Owner', 'staff', true, 'O1']
const assistant = ['secretary+O1@example.invalid', 'Assistant', 'assistant', true, 'AI-O1']
let rows: SheetsApiValues = [owner, assistant]
let failRead = false
let reads = 0
const service = new StaffService({
  readRange: async (range) => {
    reads++
    if (failRead) throw new Error('Staff sheet unavailable')
    return range === '1:1' ? [header] : rows
  },
  appendRows: async () => assert.fail('Reading status or planning must never append'),
  updateCells: async () => assert.fail('Reading status or planning must never update'),
})
let loads = 0
const routes = createStaffRoutes(service)
const gateway = new ApiGateway({ staff: async () => { loads++; return routes } }, async () => {
  throw new Error('Unexpected staff authentication')
}, async () => ({ email: 'admin@example.com', staff: { staffId: 'admin', name: 'Admin', email: 'admin@example.com', role: 'admin', departments: [] } }))

const serviceHeaders = { 'x-service-key': 'main-key' }
const path = '/api/staff/O1/secretary-status'
const call = (headers: VercelRequest['headers'], url = path, method = 'GET', query = {}) =>
  gateway.handleRequest({ method, url, query, headers } as VercelRequest)
const success = apiSuccessSchema(staffSecretaryStatusSchema)

for (const headers of [
  {}, { authorization: 'Bearer valid-admin-token' }, { 'x-service-key': 'wrongkey' },
  { 'x-service-key': ['main-key'] }, { 'x-service-key': 'secretary-key' },
  { 'x-secretary-key': 'secretary-key', 'x-assistant-id': 'AI-O1' },
  { ...serviceHeaders, 'x-secretary-key': 'secretary-key', 'x-assistant-id': 'AI-O1' },
]) assert.equal((await call(headers)).status, 403)
assert.equal((await call(serviceHeaders, path, 'PATCH')).status, 403)
delete process.env.AI_SERVICE_KEY
assert.equal((await call(serviceHeaders)).status, 403)
process.env.AI_SERVICE_KEY = 'main-key'
assert.equal(loads, 0)
assert.equal(reads, 0)

const renamedRole = (row: typeof owner, role: string) => [row[0]!, row[1]!, role, ...row.slice(3)]
const inactive = (row: typeof owner) => [...row.slice(0, 3), false, row[4]!]
const blankEmail = (row: typeof owner) => ['', ...row.slice(1)]
for (const [sheetRows, expected] of [
  [[owner, assistant], { enabled: true, role: 'staff' }],
  [[renamedRole(owner, 'admin'), assistant], { enabled: true, role: 'admin' }],
  [[assistant], { enabled: false, reason: 'owner-missing' }],
  [[inactive(owner), assistant], { enabled: false, reason: 'owner-inactive' }],
  [[owner], { enabled: false, reason: 'assistant-missing' }],
  [[owner, inactive(assistant)], { enabled: false, reason: 'assistant-inactive' }],
  [[owner, blankEmail(owner), assistant], { enabled: false, reason: 'duplicate-rows' }],
  [[owner, assistant, blankEmail(assistant)], { enabled: false, reason: 'duplicate-rows' }],
  [[renamedRole(owner, 'device'), assistant], { enabled: false, reason: 'wrong-role' }],
  [[renamedRole(owner, ''), assistant], { enabled: false, reason: 'wrong-role' }],
  [[owner, renamedRole(assistant, 'staff')], { enabled: false, reason: 'wrong-role' }],
] satisfies [SheetsApiValues, unknown][]) {
  rows = sheetRows
  const result = await call(serviceHeaders)
  assert.equal(result.status, 200)
  assert.equal(result.headers?.['Cache-Control'], 'no-store')
  assert.deepEqual(success.parse(result.body).data, expected)
  assert.equal((await service.resolveSecretary('O1'))?.onBehalfOf.role, success.parse(result.body).data.role)
}
rows = [[...owner.slice(0, 4), 'aI'], [...assistant.slice(0, 4), 'AI-aI']]
assert.deepEqual(success.parse((await call(serviceHeaders, '/api/staff/aI/secretary-status')).body).data,
  { enabled: false, reason: 'wrong-role' })
rows = [owner, assistant]
assert.equal((await call(serviceHeaders, '/api/staff/O1%20/secretary-status')).status, 422)
assert.equal((await call(serviceHeaders, '/api/[...path]', 'GET', { path: ['staff', 'O1', 'secretary-status'] })).status, 200)
failRead = true
assert.equal((await call(serviceHeaders)).status, 500)
failRead = false
assert.equal((await call(serviceHeaders)).status, 200)

const withId = (row: typeof owner, id: string) => [...row.slice(0, 4), id]
rows = [
  owner, assistant, withId(owner, 'Create'), withId(owner, 'Reactivate'), withId(inactive(assistant), 'AI-Reactivate'),
  withId(owner, 'Duplicate'), withId(blankEmail(owner), 'Duplicate'), withId(owner, 'WrongRole'),
  withId(renamedRole(assistant, 'device'), 'AI-WrongRole'), withId(owner, 'EmailConflict'),
  ['secretary+emailconflict@example.invalid', 'Device', 'device', true, 'device'],
  withId(inactive(owner), 'Inactive'), withId(owner, 'AI'), withId(owner, ''),
]
assert.deepEqual(await service.planSecretaryEnablement(), [
  { staffId: 'O1', action: 'already-enabled' },
  { staffId: 'Create', action: 'create' },
  { staffId: 'Reactivate', action: 'reactivate' },
  { staffId: 'Duplicate', action: 'skip', reason: 'duplicate-rows' },
  { staffId: 'WrongRole', action: 'skip', reason: 'wrong-role' },
  { staffId: 'EmailConflict', action: 'skip', reason: 'email-conflict' },
  { staffId: '', action: 'skip', reason: 'invalid-staff-id' },
])

console.log('staff secretary status dry test passed')
