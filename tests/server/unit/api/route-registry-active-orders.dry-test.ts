import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { employeeRoles } from '../../../../contracts/staff/staff-api.schema.js'
import { resolveRoute } from '../../../../server/api/route-registry.js'
import { apiCatalog } from '../../../../server/modules/api-contracts/api-catalog.js'
import { can } from '../../../../shared/permissions/permission-table.js'

const source = readFileSync(new URL('../../../../server/api/route-registry.ts', import.meta.url), 'utf8')
assert.match(
  source,
  /'active-orders'\s*:\s*\(\)\s*:\s*ReturnType<RouteLoader>\s*=>\s*import\('\.\.\/modules\/active-orders\/active-order\.module\.js'\)\.then\(\(module\)\s*=>\s*module\.activeOrderRoutes\)/,
)
assert.doesNotMatch(source, /^\s*import\s+.*from\s+['"][^'"]*active-order\.module\.js['"]/m)

const resolved = await resolveRoute('active-orders')
const { activeOrderRoutes } = await import('../../../../server/modules/active-orders/active-order.module.js')
assert.strictEqual(resolved, activeOrderRoutes)
assert.ok(resolved.collection)
assert.equal(resolved.item, undefined)

const entry = apiCatalog.find(({ path }) => path === '/active-orders')
assert.ok(entry)
assert.equal(entry.method, 'GET')
assert.equal(entry.query, null)
assert.equal(entry.body, null)
assert.deepEqual(entry.response?.parse([]), [])
assert.equal(entry.response?.safeParse([{}]).success, false)

for (const role of ['admin', ...employeeRoles]) {
  assert.equal(can(role, 'GET', '/active-orders'), role !== 'staff', role)
}
assert.equal(can(undefined, 'GET', '/active-orders'), false)
assert.equal(can('billing', 'POST', '/active-orders'), false)

console.log('active-orders route registry, catalog and permission dry test passed')
