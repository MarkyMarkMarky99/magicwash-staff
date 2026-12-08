import assert from 'node:assert/strict'
import { employeeRoles } from '../../../contracts/staff/staff-api.schema.js'
import { can, employeeRolesForTable } from '../../../shared/permissions/permission-table.js'

assert.deepEqual(employeeRolesForTable, employeeRoles)
assert.equal(can('admin', 'DELETE', '/anything'), true)
assert.equal(can('staff', 'GET', '/appointments'), true)
assert.equal(can('staff', 'GET', '/customers'), false)
assert.equal(can('intake', 'get', '/api/customers/customer-1/?page=1'), true)
assert.equal(can('customer_service', 'GET', '/customers/customer-1'), true)
assert.equal(can('intake', 'GET', '/job-tickets/department-work'), true)
assert.equal(can('delivery', 'GET', '/orders'), true)
assert.equal(can('delivery', 'POST', '/customers'), false)
assert.equal(can('staff', 'GET', '/staff/directory'), true)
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
