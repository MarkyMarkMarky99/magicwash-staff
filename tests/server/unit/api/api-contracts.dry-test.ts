import assert from 'node:assert/strict'
import type { VercelRequest } from '@vercel/node'
import { employeeRoles, staffRoleSchema } from '../../../../contracts/staff/staff-api.schema.js'
import { routeRegistry } from '../../../../server/api/route-registry.js'
import { apiCatalog } from '../../../../server/modules/api-contracts/api-catalog.js'
import type { StaffMember } from '../../../../server/shared/auth/staff-list.js'
import { ApiError } from '../../../../server/shared/http/api-error.js'
import { ApiGateway } from '../../../../server/shared/http/api-gateway.js'
import { can, permissionRows } from '../../../../shared/permissions/permission-table.js'
import { pendingPermissionExport } from './permission-inventory.fixture.js'

const routeKey = ({ method, path }: { method: string; path: string }) => `${method} ${path}`
const expectedKeys = [...new Set([...permissionRows.map(routeKey), ...pendingPermissionExport])].sort()
assert.deepEqual(apiCatalog.map(routeKey).sort(), expectedKeys)

const gateway = new ApiGateway(routeRegistry, async (request) => {
  const role = staffRoleSchema.safeParse(request.headers['x-test-role'])
  if (!role.success) throw ApiError.unauthorized()
  return { role: role.data, staffId: 'test-staff', email: 'staff@example.test', name: 'Test Staff', departments: [] }
})

function requestContracts(role?: StaffMember['role']) {
  return gateway.handleRequest({
    method: 'GET', url: '/api/contracts', headers: role ? { 'x-test-role': role } : {}, query: {},
  } as VercelRequest)
}

async function getContracts(role: StaffMember['role']) {
  const result = await requestContracts(role)
  assert.equal(result.status, 200)
  assert.equal(result.headers?.['Cache-Control'], 'no-store')
  const body = result.body as { success: boolean; data: { routes: Array<{
    method: string; path: string; summary: string
    query: object | null; body: object | null; response: object | null
  }> } }
  assert.equal(body.success, true)
  return body
}

assert.equal((await requestContracts()).status, 401)
const admin = await getContracts('admin')
assert.deepEqual(admin.data.routes.map(routeKey).sort(), expectedKeys)
for (const [index, entry] of apiCatalog.entries()) {
  const route = admin.data.routes[index]!
  assert.equal(routeKey(route), routeKey(entry))
  assert.match(route.summary, /^[^\r\n]+$/)
  for (const slot of ['query', 'body', 'response'] as const) {
    if (entry[slot] === null) {
      assert.equal(route[slot], null)
    } else {
      assert.equal(typeof route[slot], 'object')
      assert.ok(route[slot] && '$schema' in route[slot], routeKey(entry) + ' ' + slot)
    }
  }
}

assert.equal(can('customer_service', 'GET', '/customers/:id'), true)
assert.equal(can('customer_service', 'PATCH', '/customers/:id'), false)
for (const role of employeeRoles) {
  const { data: { routes } } = await getContracts(role)
  const keys = new Set(routes.map(routeKey))
  assert.deepEqual(routes.map(routeKey).sort(), apiCatalog.filter(({ method, path }) => can(role, method, path)).map(routeKey).sort())
  assert.ok(keys.has('GET /contracts'))
  if (role === 'customer_service') {
    assert.ok(keys.has('GET /customers/:id'))
    assert.ok(keys.has('GET /invoice-items'))
    assert.ok(keys.has('POST /customers'))
    assert.ok(!keys.has('POST /invoices'))
    assert.ok(!keys.has('PATCH /customers/:id'))
  }
  if (role === 'billing') {
    assert.ok(keys.has('GET /invoice-items'))
    assert.deepEqual(
      routes.filter(({ method }) => method !== 'GET').map(({ method, path }) => method + ' ' + path).sort(),
      ['DELETE /invoice-drafts/:id', 'POST /invoice-drafts', 'PUT /invoice-drafts/:id'],
    )
  }
}

const bytes = Buffer.byteLength(JSON.stringify(admin))
console.log(`API contracts dry test passed (${expectedKeys.length} routes, admin response ${(bytes / 1000).toFixed(2)} KB)`)
