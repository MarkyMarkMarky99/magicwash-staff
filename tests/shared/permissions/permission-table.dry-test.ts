import assert from 'node:assert/strict'
import { employeeRoles } from '../../../contracts/staff/staff-api.schema.js'
import { can, employeeRolesForTable, permissionRows } from '../../../shared/permissions/permission-table.js'

assert.deepEqual(employeeRolesForTable, employeeRoles)
assert.equal(can('admin', 'DELETE', '/anything'), true)
assert.equal(can('staff', 'GET', '/appointments'), true)
assert.deepEqual(permissionRows.find(row => row.method === 'PATCH' && row.path === '/appointments/route-order')?.roles,
  ['customer_service', 'delivery'])
for (const role of ['admin', ...employeeRoles]) {
  assert.equal(can(role, 'PATCH', '/api/appointments/route-order'),
    ['admin', 'customer_service', 'delivery'].includes(role))
}
assert.equal(can('staff', 'GET', '/customers'), false)
assert.equal(can('intake', 'get', '/api/customers/customer-1/?page=1'), true)
assert.equal(can('customer_service', 'GET', '/customers/customer-1'), true)
assert.equal(can('intake', 'GET', '/job-tickets/department-work'), true)
assert.equal(can('delivery', 'GET', '/orders'), true)
assert.equal(can('delivery', 'POST', '/customers'), false)
assert.equal(can('staff', 'GET', '/staff/directory'), true)
assert.equal(can('customer_service', 'GET', '/invoice-items'), true)
for (const path of ['/invoice-items', '/customers', '/order-items', '/price-list', '/staff/me']) {
  assert.equal(can('billing', 'GET', path), true, 'Billing GET ' + path)
}
for (const path of ['/customers', '/invoices', '/package-transactions']) {
  assert.equal(can('billing', 'POST', path), false, 'Billing POST ' + path)
}
for (const path of ['/work-orders/example', '/job-tickets/example']) {
  assert.equal(can('billing', 'PATCH', path), false, 'Billing PATCH ' + path)
}
const restrictedLinkReads = ['/customer-link-requests', '/customers/:id/linked-accounts']
for (const row of permissionRows) {
  if (row.method === 'GET' && row.roles.length > 0) {
    if (restrictedLinkReads.includes(row.path)) assert.deepEqual(row.roles, ['customer_service'])
    else assert.ok(row.roles.includes('billing'), 'Billing reads ' + row.path)
  }
  const draftWrite = row.path.startsWith('/invoice-drafts') && !row.path.endsWith('/approve')
  if (row.method !== 'GET') assert.equal(row.roles.includes('billing'), draftWrite, 'Billing ' + row.method + ' ' + row.path)
}
for (const role of employeeRoles) {
  assert.equal(can(role, 'GET', '/staff'), true)
  assert.equal(can(role, 'GET', '/staff/id'), true)
  assert.equal(can(role, 'GET', '/staff/directory-extra'), true, 'matches the general Staff detail route')
  assert.equal(can(role, 'PATCH', '/staff/id'), false)
}
assert.equal(can('staff', 'GET', '/no-route'), false)
assert.equal(can('staff', 'POST', '/stock-takes/scans'), false)
assert.equal(can('intake', 'POST', '/order-intakes/order-1/garments'), true)
assert.equal(can('intake', 'POST', '/order-intakes/garments'), false)
for (const role of ['unknown', 'device', 'assistant', 'customerService', '', null, undefined]) {
  assert.equal(can(role, 'GET', '/appointments'), false)
}
console.log('Shared permission table dry test passed')
