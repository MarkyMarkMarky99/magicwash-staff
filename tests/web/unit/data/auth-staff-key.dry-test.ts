import assert from 'node:assert/strict'
import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { useAuthStore } from '@/data/auth/auth.store'
import { getCurrentStaff } from '@/data/auth/auth.service'
import { getSavedStaffKey, issueMyStaffKey, issueStaffKeyFor } from '@/data/auth/staff-key.service'
import { authFetch } from '@/shared/api/firebase-auth'

const stored = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  },
})

const staff = { staffId: 'staff-id', email: '', name: 'Staff', role: 'staff', departments: ['Washing', 'Packaging'] }
const token = 'test-staff-session'
const key = `MWK-${'A'.repeat(43)}`
const session = { token, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }
let exchangeCalls = 0
let meCalls = 0
let rejectProfile = false
const success = (data: unknown) => Response.json({ success: true, data })
globalThis.fetch = async (input, init) => {
  const auth = new Headers(init?.headers).get('Authorization')
  if (input === '/api/auth/key-session') {
    exchangeCalls += 1
    assert.equal(init?.method, 'POST')
    assert.equal(auth, null)
    return JSON.parse(String(init.body)).key === key ? success(session) : new Response(null, { status: 401 })
  }
  if (input === '/api/auth/me' || input === '/api/invalid-session') {
    meCalls += 1
    assert.equal(auth, `Bearer ${token}`)
    return rejectProfile || input === '/api/invalid-session' ? new Response(null, { status: 401 }) : success(staff)
  }
  if (input === '/api/auth/staff-key') {
    assert.equal(init?.method, 'POST')
    const { staffId = staff.staffId } = JSON.parse(String(init.body))
    return success({ staffId, key })
  }
  assert.fail(`Unexpected request ${String(input)}`)
}

let pinia = createPinia()
function newStore() {
  disposePinia(pinia)
  pinia = createPinia()
  setActivePinia(pinia)
  return useAuthStore()
}

const store = newStore()
await store.ready()
assert.equal(store.status, 'signedOut')
assert.equal(store.signInMethod, null)
await store.signInWithStaffKey('bad key')
assert.equal(store.status, 'signedOut')
assert.match(store.error ?? '', /[ก-๙]/)
assert.equal(stored.has('mw.staffSession'), false)

rejectProfile = true
await store.signInWithStaffKey(key)
assert.equal(store.status, 'signedOut')
assert.match(store.error ?? '', /[ก-๙]/)
assert.equal(stored.has('mw.staffSession'), false)
rejectProfile = false
await store.signInWithStaffKey(key)
assert.equal(store.status, 'signedIn')
assert.deepEqual(store.staff, staff)
assert.equal(store.signInMethod, 'staffKey')
assert.equal(store.error, null)
assert.deepEqual(JSON.parse(stored.get('mw.staffSession')!), session)

const restored = newStore()
await restored.ready()
assert.equal(restored.status, 'signedIn')
assert.deepEqual(restored.staff, staff)
assert.equal(restored.signInMethod, 'staffKey')
assert.equal(exchangeCalls, 3)
assert.equal(meCalls, 3)
await restored.signOut()
assert.equal(restored.status, 'signedOut')
assert.equal(restored.signInMethod, null)
assert.equal(stored.has('mw.staffSession'), false)

stored.set('mw.staffSession', JSON.stringify({ ...session, expiresAt: new Date(0).toISOString() }))
const expired = newStore()
await expired.ready()
assert.equal(expired.status, 'signedOut')
assert.equal(stored.has('mw.staffSession'), false)
assert.equal(meCalls, 3)

stored.set('mw.staffSession', JSON.stringify(session))
assert.deepEqual(await Promise.all([getCurrentStaff(), getCurrentStaff()]), [staff, staff])
assert.equal(meCalls, 5)
assert.equal((await authFetch('/api/invalid-session')).status, 401)
assert.equal(stored.has('mw.staffSession'), false)
assert.equal(await issueMyStaffKey(), key)
assert.equal(getSavedStaffKey(staff.staffId), key)
assert.equal(await issueStaffKeyFor('other-staff'), key)
assert.equal(getSavedStaffKey('other-staff'), null)

disposePinia(pinia)
console.log('auth staff key dry test passed')
