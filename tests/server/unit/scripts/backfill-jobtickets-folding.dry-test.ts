import assert from 'node:assert/strict'
import { hasFoldingRate, planFoldingBackfill, toSheetRow, verifyFoldingBackfill, type FoldingSources, type SheetRow } from '../../../../scripts/one-off/backfill-jobtickets-folding.js'

const now = '2026-12-28 10:00:00'
const tag = '00000012'
const ticket = (prefix: string, department: string, step_no: string, extra: SheetRow = {}): SheetRow => ({
  id: `${prefix}-a-${tag}-${prefix}-STANDARD`, order_id: 'a', laundry_item_id: tag, scope: 'ITEM', department, step_no, task_code: `${prefix}-STANDARD`,
  status: 'Pending', customer_id: 'c1', due_date: '2026-12-30', notes: '', ...extra,
})
const wash = (extra?: SheetRow) => ticket('WSH', 'Washing', '1', extra)
const fold = (extra?: SheetRow) => ticket('FLD', 'Folding', '2', extra)
const pack = (extra?: SheetRow) => ticket('PCK', 'Packaging', '2', extra)
const packId = `PCK-a-${tag}-PCK-STANDARD`
const plan = (tickets: SheetRow[], overrides: Partial<FoldingSources> = {}) => planFoldingBackfill({
  orders: [{ id: 'a', status: 'APPROVED', service_type: 'WASH' }],
  // A numeric tag may come back from the sheet without its leading zeros.
  lines: [], garments: [], photos: [{ order_id: 'a', item_id: '12', orderitem_id: '' }], bags: [], tickets, ...overrides,
}, now)

// Work not yet at Packaging becomes Pending, whatever Washing's progress is.
for (const status of ['Pending', 'In Progress', 'Completed']) {
  const result = plan([wash({ status }), pack()])
  assert.deepEqual(result.moves, [packId])
  assert.equal(result.appends.length, 1)
  assert.deepEqual(result.reports, [])
  const [row] = result.appends
  assert.deepEqual([row!.id, row!.laundry_item_id, row!.department, row!.task_code, row!.step_no, row!.status, row!.work_minutes, row!.due_date],
    [`FLD-a-${tag}-FLD-STANDARD`, tag, 'Folding', 'FLD-STANDARD', 2, 'Pending', 2, '2026-12-30'])
  assert.ok(!('started_at' in row!) && !('completed_at' in row!))
}

// Garments that already reached Packaging or a bag get history, never new open work.
const started = plan([wash({ status: 'Completed' }), pack({ status: 'In Progress', started_at: '2026-12-27 09:00:00', notes: 'Rush' })]).appends[0]!
assert.deepEqual([started.status, started.started_at, started.completed_at], ['Completed', '2026-12-27 09:00:00', '2026-12-27 09:00:00'])
assert.match(started.notes!, /^Rush\nFolding backfill/)
assert.ok(!('scanned_by' in started) && !('started_by' in started))
assert.equal(plan([wash(), pack({ status: 'Completed' })]).appends[0]!.completed_at, now)
assert.equal(plan([wash(), pack()], { bags: [{ order_id: 'a', laundry_item_id: '12' }] }).appends[0]!.status, 'Completed')

// Interrupted run, tied steps and a finished route.
const interrupted = plan([wash(), pack({ step_no: '3' })])
assert.deepEqual([interrupted.moves, interrupted.appends.length], [[], 1])
const tied = plan([wash(), fold(), pack()])
assert.deepEqual([tied.moves, tied.appends.length], [[packId], 0])
const finished = plan([wash(), fold(), pack({ step_no: '3' })])
assert.deepEqual([finished.moves, finished.appends, finished.done, finished.reports], [[], [], 1, []])

// Anything unclear is reported and left alone.
for (const tickets of [
  [], [pack()], [wash()], [wash(), pack({ status: 'Cancelled' })], [wash(), pack({ deleted_at: now })],
  [wash(), pack(), pack({ id: 'second' })], [wash(), ticket('IRN', 'Ironing', '2'), pack({ step_no: '3' })],
  [wash(), pack({ step_no: '5' })], [wash(), fold({ deleted_at: now }), pack()],
]) {
  const result = plan(tickets)
  assert.deepEqual([result.moves, result.appends, result.reports.length], [[], [], 1])
}

for (const tickets of [
  [wash(), pack({ status: '' })], [wash(), pack({ task_code: 'PCK-OTHER' })], [wash({ task_code: '' }), pack()],
  [wash(), fold({ task_code: 'OTHER' }), pack({ step_no: '3' })], [wash(), fold({ id: 'old', deleted_at: now }), pack()],
  [wash(), pack({ due_date: '30/12/2026' })], [wash({ status: 'Completed' }), pack({ status: 'In Progress', started_at: '27/12/2026 9:15' })],
]) {
  const result = plan(tickets)
  assert.deepEqual([result.moves, result.appends, result.reports.length], [[], [], 1])
}
assert.equal(plan([wash(), pack()], { photos: [{ order_id: 'a', item_id: '' }] }).reports[0]!.reason, 'garment without a tag')
assert.equal(plan([wash(), pack()], { orders: [{ id: 'a', status: 'APPROVED', service_type: '' }] }).reports[0]!.reason, 'garment without a service type')

// Inconsistent existing progress is migrated and pointed out.
const reasons = (tickets: SheetRow[], bags: SheetRow[] = []) => plan(tickets, { bags }).reports.map(({ reason }) => reason)
assert.deepEqual(reasons([wash({ status: 'Completed' }), pack({ status: 'Completed' })]), [])
assert.deepEqual(reasons([wash(), pack({ status: 'Completed' })]), ['check: past Folding, Washing still open'])
assert.deepEqual(reasons([wash({ status: 'Completed' }), pack()], [{ order_id: 'a', laundry_item_id: tag }]), ['check: past Folding, bagged but Packaging Pending'])
assert.deepEqual(reasons([wash({ status: 'Completed' }), fold(), pack({ status: 'Completed' })]), ['check: past Folding, Folding still open'])

// Text survives USER_ENTERED, and numbers and dates stay typed.
const sheetRow = toSheetRow({ ...plan([wash(), pack({ notes: '=1+1' })]).appends[0]!, customer_id: null })
assert.deepEqual([sheetRow.laundry_item_id, sheetRow.notes, sheetRow.customer_id, sheetRow.due_date, sheetRow.step_no, sheetRow.work_minutes],
  [`'${tag}`, "'=1+1", null, '2026-12-30', 2, 2])

// Verification looks at every planned ticket.
const planned = plan([wash(), pack()])
const saved = fold({ work_minutes: '2' })
const moved = pack({ step_no: '3' })
assert.deepEqual(verifyFoldingBackfill(planned, [moved, saved]), [])
assert.deepEqual(verifyFoldingBackfill(planned, [moved, { ...saved, status: 'In Progress' }]), [])
assert.deepEqual(verifyFoldingBackfill(planned, [pack(), saved]), [packId])
for (const rows of [[], [saved, saved], [{ ...saved, work_minutes: '' }], [{ ...saved, step_no: '1' }], [{ ...saved, laundry_item_id: '12' }],
  [{ ...saved, status: 'Cancelled' }], [{ ...saved, deleted_at: now }]]) {
  assert.deepEqual(verifyFoldingBackfill(planned, [moved, ...rows]), [saved.id])
}
const history = plan([wash({ status: 'Completed' }), pack({ status: 'Completed', completed_at: now })])
assert.deepEqual(verifyFoldingBackfill(history, [moved, saved]), [saved.id])
assert.deepEqual(verifyFoldingBackfill(history, [moved, { ...saved, status: 'Completed', completed_at: now }]), [])

// The linked line decides the service; the order header is only the fallback.
const linked = (service: string, header: string) => plan([wash(), pack()], {
  orders: [{ id: 'a', status: 'APPROVED', service_type: header }],
  lines: [{ id: 'line', order_id: 'a', service_type: service }, { id: 'line', order_id: 'other', service_type: 'DRCL' }], photos: [{ order_id: 'a', item_id: tag, orderitem_id: 'line' }],
}).appends.length
assert.deepEqual([linked('WASH', 'WSIR'), linked('WSIR', 'WASH'), linked('IRON', 'WASH')], [1, 0, 0])

// Only approved orders are touched, and live OrderGarments replace photos as the garment source.
for (const status of ['PENDING', 'RECEIVED', 'SUBMITTED', 'COMPLETED', 'CANCELLED', '']) {
  const result = plan([wash(), pack()], { orders: [{ id: 'a', status, service_type: 'WASH' }] })
  assert.deepEqual([result.moves, result.appends, result.reports], [[], [], []])
}
const fromGarments = plan([wash(), pack()], { garments: [{ order_id: 'a', laundry_item_id: tag }], photos: [{ order_id: 'a', item_id: 'OTHER001' }] })
assert.deepEqual([fromGarments.appends.length, fromGarments.reports.length], [1, 0])

const rate = { task_code: 'FLD-STANDARD', department: 'Folding', minutes: '2', active: 'TRUE' }
assert.equal(hasFoldingRate([rate]), true)
for (const rates of [[], [rate, rate], [{ ...rate, minutes: '3' }], [{ ...rate, active: 'FALSE' }], [{ ...rate, department: 'Ironing' }]]) {
  assert.equal(hasFoldingRate(rates), false)
}

console.log('folding backfill dry test passed')
