import assert from 'node:assert/strict'
import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { useAuthStore } from '@/data/auth/auth.store'
import { useCan } from '@/data/auth/use-can'

const pinia = createPinia()
setActivePinia(pinia)
const auth = useAuthStore()
const can = useCan()

function signIn(role: string | null): void {
  auth.staff = role === null ? null : { staffId: 'S1', email: '', name: 'Tester', departments: [], role } as typeof auth.staff
  auth.status = role === null ? 'signedOut' : 'signedIn'
}

signIn(null)
assert.equal(can('GET', '/job-tickets'), false, 'signed out: nothing is allowed')

signIn('admin')
assert.equal(can('GET', '/customers'), true)
assert.equal(can('POST', '/job-tickets/reopen'), true, 'admin passes rows no other role holds')

signIn('staff')
assert.equal(can('GET', '/job-tickets/department-work'), true)
assert.equal(can('POST', '/job-tickets/complete-orders'), true)
assert.equal(can('GET', '/customers'), false)
assert.equal(can('GET', '/api/customers/abc?x=1'), false, 'an /api prefix and query string are ignored')
assert.equal(can('GET', '/staff/directory'), true, 'every role reads the staff directory')
assert.equal(can('GET', '/staff'), true, 'every role can read the roster')
assert.equal(can('GET', '/staff/S2'), true)
assert.equal(can('PATCH', '/staff/S2'), false)

signIn('intake')
assert.equal(can('POST', '/work-orders'), true)
assert.equal(can('GET', '/customers'), true)
assert.equal(can('GET', '/invoices'), false)

signIn('customer_service')
assert.equal(can('GET', '/invoices'), true)
assert.equal(can('POST', '/appointments'), true)
assert.equal(can('POST', '/work-orders'), false)

signIn('delivery')
assert.equal(can('POST', '/appointments'), true)
assert.equal(can('GET', '/customer-packages'), false)

// The role is read at call time, so a bound helper follows a role change.
signIn('staff')
const before = can('GET', '/customers')
signIn('intake')
assert.equal(before, false)
assert.equal(can('GET', '/customers'), true)

// A pending session carries no role.
auth.staff = { staffId: 'S1', email: '', name: 'Tester', departments: [], role: 'admin' } as typeof auth.staff
auth.status = 'pending'
assert.equal(can('GET', '/customers'), false, 'only a signed-in session has a role')

disposePinia(pinia)
console.log('useCan dry test passed')
