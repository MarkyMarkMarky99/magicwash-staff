import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { useStaffStore } from '@/data/staff/staff.store'
import type { StaffDto } from '@/data/staff/staff.service'
import { rankDay } from '@/features/staff/utils/staff-performance'

const employee: StaffDto = { staffId: 'owner', name: 'Employee', email: 'employee@example.test',
  role: 'staff', active: true, departments: ['Washing'], phone: '', address: '', position: '', startDate: '' }
const serviceAccount = { ...employee, staffId: 'AI-owner', name: 'Service account', role: 'staff' as const }
const directoryEmployee = { staffId: employee.staffId, name: employee.name, role: employee.role, active: true, departments: employee.departments }
let failDirectory = false
let rosterForbidden = false
const previousFetch = globalThis.fetch
const requests: string[] = []
globalThis.fetch = async (input) => {
  const url = String(input)
  requests.push(url)
  if (url === '/api/staff') {
    if (rosterForbidden) return Response.json({ success: false, error: { message: 'Forbidden' } }, { status: 403 })
    return Response.json({ success: true, data: [employee, serviceAccount] })
  }
  if (url === '/api/staff/directory') {
    if (failDirectory) return Response.json({ success: false, error: { message: 'Unavailable' } }, { status: 500 })
    return Response.json({ success: true, data: [directoryEmployee, serviceAccount] })
  }
  assert.fail(`Unexpected request ${url}`)
}

try {
  setActivePinia(createPinia())
  const store = useStaffStore()
  await Promise.all([store.loadRoster(), store.loadDirectory()])
  assert.deepEqual(requests.sort(), ['/api/staff', '/api/staff/directory'])
  assert.deepEqual(store.items, [employee, serviceAccount])
  assert.equal(store.nameOf(serviceAccount.staffId), serviceAccount.name)
  assert.equal(store.nameOf(employee.staffId), employee.name)

  const day = '2026-11-24'
  const board = rankDay(store.items, [
    { id: 'e1', jobTicketId: 'T1', type: 'EARN', department: 'Washing', minutes: 10,
      staffId: employee.staffId, createdAt: day, createdBy: employee.staffId },
    { id: 'v1', jobTicketId: 'T1', type: 'VOID', department: 'Washing', minutes: -5,
      staffId: employee.staffId, createdAt: day, createdBy: serviceAccount.staffId },
    { id: 'e2', jobTicketId: 'T2', type: 'EARN', department: 'Washing', minutes: 20,
      staffId: serviceAccount.staffId, createdAt: day, createdBy: serviceAccount.staffId },
  ], day)
  assert.deepEqual(board.map((entry) => [entry.member.staffId, entry.points]), [['AI-owner', 20], ['owner', 5]])

  failDirectory = true
  await store.loadDirectory()
  assert.ok(store.directoryError)
  assert.equal(store.nameOf(serviceAccount.staffId), serviceAccount.name, 'Failed reloads retain audit display names')
  failDirectory = false
  store.reset()
  assert.equal(store.nameOf(serviceAccount.staffId), serviceAccount.staffId)

  // The directory loads on its own: a role without the roster still resolves names and recipients.
  rosterForbidden = true
  requests.length = 0
  await store.loadDirectory()
  assert.deepEqual(requests, ['/api/staff/directory'], 'the directory does not request the roster')
  assert.equal(store.directoryLoaded, true)
  assert.equal(store.loaded, false)
  assert.equal(store.nameOf(serviceAccount.staffId), serviceAccount.name)
  assert.deepEqual(store.people.map((person) => person.staffId), ['owner', 'AI-owner'], 'converted service accounts are ordinary Staff')
  assert.equal(store.nameOf('owner'), employee.name, 'names resolve from the directory without the roster')
  await store.loadRoster()
  assert.equal(store.loaded, false)
  assert.ok(store.error, 'a refused roster reports its own error')
  assert.equal(store.directoryError, null, 'a refused roster leaves the directory untouched')
  rosterForbidden = false
  store.reset()
  assert.equal(store.directoryLoaded, false)
  store.$dispose()
} finally {
  globalThis.fetch = previousFetch
}
console.log('staff roster and history names dry test passed')
