import assert from 'node:assert/strict'
import { packDate, ticketMatchesDay } from '../../../shared/job-tickets/department-day.js'

for (const [due, expected] of [
  ['2026-12-01', '2026-11-30'],
  ['2027-01-01', '2026-12-31'],
  ['2024-03-01', '2024-02-29'],
  ['2026-03-01', '2026-02-28'],
  ['2026-12-02', '2026-12-01'],
  ['2026-02-29', null],
  [null, null],
] as const) assert.equal(packDate(due), expected)

const pending = { status: 'Pending', dueDate: '2026-12-02', startedAt: '2026-12-03', completedAt: null }
const inProgress = { ...pending, status: 'In Progress' }
const completed = { ...inProgress, status: 'Completed', completedAt: '2026-12-04' }

assert.equal(ticketMatchesDay(pending, 'PENDING', '2026-12-01'), true)
assert.equal(ticketMatchesDay(pending, 'ALL', '2026-12-03'), false)
assert.equal(ticketMatchesDay(pending, 'PENDING', '2026-12-02'), false)
assert.equal(ticketMatchesDay(inProgress, 'IN PROGRESS', '2026-12-03'), true)
assert.equal(ticketMatchesDay(inProgress, 'PENDING', '2026-12-01'), false)
assert.equal(ticketMatchesDay(completed, 'IN PROGRESS', '2026-12-03'), false)
assert.equal(ticketMatchesDay(completed, 'COMPLETED', '2026-12-04'), true)
for (const date of ['2026-12-01', '2026-12-03', '2026-12-04']) {
  assert.equal(ticketMatchesDay(completed, 'ALL', date), true)
  assert.equal(ticketMatchesDay({ ...completed, status: 'Cancelled' }, 'ALL', date), false)
  assert.equal(ticketMatchesDay({ ...completed, deletedAt: date }, 'ALL', date), false)
}
assert.equal(ticketMatchesDay({ ...pending, dueDate: null }, 'PENDING', '2026-12-01'), false)
console.log('department-day matcher dry test passed')
