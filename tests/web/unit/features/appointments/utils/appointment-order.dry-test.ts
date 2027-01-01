import assert from 'node:assert/strict'
import { applyAppointmentMove, isLiftableStatus, isSameOrder } from '../../../../../../src/features/appointments/utils/appointment-order'

type Row = { appointmentId: string; timeSlot: '10:00-12:00' | '13:00-15:00' }
const rows: Row[] = [
  { appointmentId: 'a', timeSlot: '10:00-12:00' },
  { appointmentId: 'other-tab', timeSlot: '10:00-12:00' },
  { appointmentId: 'b', timeSlot: '10:00-12:00' },
  { appointmentId: 'c', timeSlot: '13:00-15:00' },
]
const idsIn = (items: Row[], slot: Row['timeSlot']) => items.filter((item) => item.timeSlot === slot).map((item) => item.appointmentId)

const sameSlot = applyAppointmentMove(rows, { appointmentId: 'b', timeSlot: '10:00-12:00', orderedIds: ['b', 'a'] })
assert.deepEqual(idsIn(sameSlot, '10:00-12:00'), ['b', 'other-tab', 'a'])

const crossSlot = applyAppointmentMove(rows, { appointmentId: 'a', timeSlot: '13:00-15:00', orderedIds: ['c', 'a'] })
assert.deepEqual(idsIn(crossSlot, '13:00-15:00'), ['c', 'a'])
assert.deepEqual(idsIn(crossSlot, '10:00-12:00'), ['other-tab', 'b'])

const undone = applyAppointmentMove(crossSlot, { appointmentId: 'a', timeSlot: '10:00-12:00', orderedIds: ['a', 'b'] })
assert.deepEqual(idsIn(undone, '10:00-12:00').filter((id) => id !== 'other-tab'), ['a', 'b'])
assert.equal(rows[0]!.timeSlot, '10:00-12:00')

assert.equal(applyAppointmentMove(rows, { appointmentId: 'gone', timeSlot: '13:00-15:00', orderedIds: ['gone', 'c'] }).length, rows.length)

assert.equal(isSameOrder(['a', 'b'], ['a', 'b']), true)
assert.equal(isSameOrder(['a', 'b'], ['b', 'a']), false)
assert.equal(isSameOrder(['a'], ['a', 'b']), false)

for (const status of ['COMPLETED', 'CANCELLED', 'NO_SHOW'] as const) assert.equal(isLiftableStatus(status), false)
for (const status of ['PENDING', 'CONFIRMED', 'IN_TRANSIT'] as const) assert.equal(isLiftableStatus(status), true)

console.log('appointment-order dry tests passed')
