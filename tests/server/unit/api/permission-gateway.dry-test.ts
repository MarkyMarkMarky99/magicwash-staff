import assert from 'node:assert/strict'
import type { VercelRequest } from '@vercel/node'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { employeeRoles } from '../../../../contracts/staff/staff-api.schema.js'
import { routeRegistry } from '../../../../server/api/route-registry.js'
import { authenticateStaff } from '../../../../server/shared/auth/staff-auth.js'
import { hashStaffKey } from '../../../../server/shared/auth/staff-credentials.js'
import { ApiGateway } from '../../../../server/shared/http/api-gateway.js'
import type { ApiHandler } from '../../../../server/shared/http/api-handler.js'
import { SheetsApiClient } from '../../../../server/shared/repositories/sheets-api.client.js'
import { permissionRows } from '../../../../shared/permissions/permission-table.js'
import { handlerAliases, pendingPermissionExport, routeInventory } from './permission-inventory.fixture.js'

const routeKey = (method: string, path: string) => method + ' ' + path.replace(/:\w+/g, ':id')
const fixtureKeys = routeInventory.map(({ method, path }) => routeKey(method, path))
assert.equal(new Set(fixtureKeys).size, fixtureKeys.length)
const grants = new Map(permissionRows.map(({ method, path, roles }) => [routeKey(method, path), roles]))
assert.equal(grants.size, permissionRows.length)
assert.deepEqual([...new Set([...grants.keys(), ...pendingPermissionExport])].sort(), routeInventory.filter(row => row.grant !== 'exempt')
  .map(({ method, path }) => routeKey(method, path)).sort())
for (const { method, path, grant } of routeInventory) {
  const key = routeKey(method, path)
  if (grant !== 'exempt') {
    const roles = grants.get(key) ?? (pendingPermissionExport.has(key) ? [] : undefined)
    assert.deepEqual(roles, grant === '-' ? [] : grant.split(','))
  }
}

const roles = ['admin', ...employeeRoles] as const
const keys = roles.map((_, index) => 'MWK-' + String(index).repeat(42) + 'A')
const project = 'permission-matrix-dry-test'
process.env.STAFF_SPREADSHEET_ID = project
process.env.FIREBASE_PROJECT_ID = project
process.env.PRINT_API_KEY = 'test-print-key'
SheetsApiClient.prototype.readRange = async (range) => {
  if (range === 'A:D') return [
    ['StaffId', 'KeyHash', 'IssuedAt', 'IssuedBy'],
    ...roles.map((role, index) => [role, hashStaffKey(keys[index]!), '', '']),
  ]
  assert.equal(range, 'A:J')
  return [
    ['Email', 'Name', 'Role', 'Active', 'StaffId', 'Phone', 'Address', 'Position', 'StartDate', 'Departments'],
    ...roles.map(role => [role + '@example.test', role, role, true, role, '', '', '', '', 'Packaging']),
    ['ai@example.test', 'Legacy AI', 'staff', true, 'AI'],
  ]
}

const { privateKey, publicKey } = await generateKeyPair('RS256')
const jwk = { ...await exportJWK(publicKey), kid: 'permission-test', alg: 'RS256' }
globalThis.fetch = async (input) => {
  assert.equal(String(input), 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
  return Response.json({ keys: [jwk] })
}
async function google(role: string) {
  const token = await new SignJWT({ email: role + '@example.test', email_verified: true })
    .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
    .setIssuer('https://securetoken.google.com/' + project).setAudience(project)
    .setSubject('firebase-staff').setIssuedAt().setExpirationTime('5m').sign(privateKey)
  return { authorization: 'Bearer ' + token }
}

const registeredKeys: string[] = []
const aliasesSeen = new Set<string>()
for (const [moduleName, load] of Object.entries(routeRegistry)) {
  const routes = await load()
  const slots: [string, ApiHandler | undefined][] = [['', routes.collection], ['/:id', routes.item]]
  for (const [name, handler] of Object.entries(routes.namedItems ?? {})) slots.push(['/' + name, handler])
  for (const [name, handler] of Object.entries(routes.nestedItems ?? {})) slots.push(['/' + name + '/:id', handler])
  for (const [name, action] of Object.entries(routes.itemActions ?? {})) {
    slots.push(['/:id/' + name, action.collection], ['/:id/' + name + '/:id', action.item])
  }
  for (const [suffix, handler] of slots) {
    if (!handler) continue
    const path = '/' + moduleName + suffix
    const result = await handler.handleRequest({ method: 'OPTIONS', headers: {}, params: {}, query: {}, body: undefined })
    assert.equal(result.status, 405)
    for (const method of String(result.headers?.Allow ?? '').split(', ').filter(Boolean)) {
      const key = routeKey(method, path)
      if (handlerAliases[key]) aliasesSeen.add(key)
      for (const variant of handlerAliases[key] ?? [path]) registeredKeys.push(routeKey(method, variant))
    }
    // Keep production route selection and authentication, using a dry controller response.
    handler.handleRequest = async req => ({ status: 200, body: req.staff?.staffId })
  }
}
assert.deepEqual([...aliasesSeen].sort(), Object.keys(handlerAliases).sort())
assert.deepEqual(registeredKeys.sort(), fixtureKeys.sort())

const gateway = new ApiGateway(routeRegistry, authenticateStaff)
const call = (method: string, path: string, headers: VercelRequest['headers'] = {}) =>
  gateway.handleRequest({ method, url: '/api' + path, headers, query: {}, body: {} } as VercelRequest)

let cases = 0
for (const [index, role] of roles.entries()) {
  const bearer = await google(role)
  for (const headers of [bearer, { 'x-api-key': keys[index] }]) {
    for (const { method, path, grant } of routeInventory) {
      const samplePath = path.replace(/:\w+/g, 'sample-id')
      const publicRoute = /^\/(delivery-tracking|invoice-links|customer-auth|customer-app|customer-bot|customer-link-telegram)(?:\/|$)/.test(samplePath)
      const noStaff = publicRoute || path === '/auth/key-session'
      const hasKey = 'x-api-key' in headers
      const dispatched = grant === 'exempt' || role === 'admin' || grant.split(',').includes(role)
      const expected = samplePath.startsWith('/customer-app/') || (path === '/auth/staff-key' && hasKey) ? 401 : dispatched ? 200 : 403
      const result = await call(method, samplePath, headers)
      const description = [role, hasKey ? 'key' : 'Google', method, samplePath].join(' ')
      assert.equal(result.status, expected, description)
      if (expected === 200) assert.equal(result.body, noStaff ? undefined : role, description)
      cases++
    }
  }
}

for (const { method, path } of routeInventory.filter(row => /^\/(delivery-tracking|invoice-links|customer-auth)\//.test(row.path))) {
  assert.equal((await call(method, path.replace(/:\w+/g, 'sample-id'))).status, 200)
}
assert.equal((await call('GET', '/portal/orders')).status, 404)
const onboard = await google('unlisted')
assert.equal((await call('GET', '/staff/me', onboard)).status, 200)
assert.equal((await call('POST', '/staff', onboard)).status, 200)
assert.equal((await call('GET', '/auth/me', onboard)).status, 403)
assert.equal((await call('GET', '/invoices/sample-id', { 'x-print-api-key': 'test-print-key' })).status, 200)
assert.equal((await call('GET', '/invoices/sample-id', { 'x-print-api-key': 'wrong' })).status, 401)
for (const headers of [{ 'x-service-key': 'retired-key' }, { 'x-secretary-key': 'retired-key', 'x-assistant-id': 'AI' }]) {
  assert.equal((await call('GET', '/customers', headers)).status, 401)
  assert.equal((await call('GET', '/customers', { ...headers, ...await google('staff') })).status, 403)
}
const staffBearer = await google('staff')
for (const path of ['/customers', '/work-orders', '/work-orders/sample-id', '/active-orders']) {
  assert.equal((await call('GET', path, staffBearer)).status, 403, `staff GET ${path}`)
}
assert.equal((await call('GET', '/customers', { ...staffBearer, 'x-operator-id': 'admin' })).status, 403)
assert.equal((await call('GET', '/staff/sample-id/secretary-status', await google('admin'))).status, 404)
assert.equal((await call('PATCH', '/staff/secretary/admin', await google('admin'))).status, 404)
assert.equal((await call('POST', '/bag-tag-prints', await google('admin'))).status, 404)
console.log('Permission gateway matrix passed (' + cases + ' requests across ' + routeInventory.length + ' routes)')
