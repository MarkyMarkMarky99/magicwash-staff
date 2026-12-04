import assert from 'node:assert/strict'
import type { JobTicketDto } from '@/data/job-tickets/job-ticket.service'
import {
  ADVANCE_BATCH_LIMIT, advanceSummary, filterAlreadyAdvanced, nextAdvanceBatch,
  readSavedScanQueue, resolveScanTag, restoreScanQueue, scanGarmentCount,
} from '@/features/job-tickets/department-work'
import { presentStartOrderResult } from '@/features/job-tickets/scan-result'

const pending: JobTicketDto = {
  id: 'iron', orderId: '123', laundryItemId: '00000012', scope: 'ITEM', department: 'Ironing',
  taskCode: 'IRN-A', stepNo: 3, status: 'Pending', startedAt: null, startedBy: null, completedAt: null,
  orderName: null, customerId: null, dueDate: null, specialInstructions: null, notes: null,
  scannedBy: null, photoEvidenceUrl: null, createdAt: null, createdBy: null, updatedAt: null,
  updatedBy: null, deletedAt: null, deletedBy: null, workMinutes: 12,
}
const progress = { ...pending, id: 'iron-next', taskCode: 'IRN-B', status: 'In Progress' } as const
const completed = { ...pending, status: 'Completed' } as const
const scan = (rows: JobTicketDto[]) => resolveScanTag('MWG-00000012', rows, 'In Progress', [], 'Ironing')
const pendingEntry = { ticketId: pending.id, orderId: pending.orderId, tag: pending.laundryItemId!, observedStatus: 'Pending' } as const

assert.deepEqual(scan([pending]).entry, pendingEntry)
assert.equal(scan([pending, progress]).entry?.ticketId, progress.id)
assert.equal(scan([pending, progress]).entry?.observedStatus, 'In Progress')
assert.equal(scan([pending, { ...progress, status: 'Pending' }]).message,
  '2 tasks for this tag (IRN-A, IRN-B). Start them from the Pending tab')
assert.equal(scan([completed]).message, 'Already completed')
assert.deepEqual(filterAlreadyAdvanced([pendingEntry], [pending], 'In Progress'), [pendingEntry])
assert.deepEqual(filterAlreadyAdvanced([pendingEntry], [completed], 'In Progress'), [])

const observedInProgress = { ...pendingEntry, observedStatus: 'In Progress' } as const
assert.deepEqual(restoreScanQueue([pendingEntry, observedInProgress], [pending], 'In Progress', 'Ironing'), [pendingEntry])
assert.deepEqual(restoreScanQueue([observedInProgress], [pending], 'In Progress', 'Ironing'), [observedInProgress])
const { observedStatus, ...preVersion } = observedInProgress
assert.equal(observedStatus, 'In Progress')
assert.deepEqual(readSavedScanQueue([preVersion], 'In Progress'), { sent: [observedInProgress], unsent: [] })
assert.deepEqual(readSavedScanQueue({
  version: 2, unsent: [observedInProgress, { ...pendingEntry, ticketId: 'unsent' }], sent: [observedInProgress],
}, 'In Progress'), { sent: [observedInProgress], unsent: [{ ...pendingEntry, ticketId: 'unsent' }] })

const sameGarment = { ...pendingEntry, ticketId: progress.id }
const others = Array.from({ length: ADVANCE_BATCH_LIMIT - 1 }, (_, index) => ({
  ...pendingEntry, ticketId: 'other-' + index, tag: 'other-' + index,
}))
const batch = nextAdvanceBatch([pendingEntry, ...others, sameGarment], 'Ironing')
assert.equal(batch.length, ADVANCE_BATCH_LIMIT)
assert.ok(batch.includes(pendingEntry) && batch.includes(sameGarment))
assert.equal(scanGarmentCount([pendingEntry, sameGarment, { ...sameGarment, orderId: '456' }]), 2)

const sideEffects = {
  autoCompleted: [{ ticketId: 'wash', department: 'Washing', laundryItemId: pendingEntry.tag }],
  reset: [{ ticketId: 'pack', department: 'Packaging', laundryItemId: pendingEntry.tag }],
} as const
const changed = { autoCompleted: [...sideEffects.autoCompleted], reset: [...sideEffects.reset] }
const blocked = [
  { ticketId: 'a', laundryItemId: pendingEntry.tag, blockedByDepartment: 'Packaging', reason: 'later_completed' },
  { ticketId: 'b', laundryItemId: pendingEntry.tag, blockedByDepartment: 'Washing', reason: 'earlier_cancelled' },
  { ticketId: 'c', laundryItemId: pendingEntry.tag, blockedByDepartment: 'Packaging', reason: 'bagged' },
] as const
const blockerText = '3 blocked · Blocked: Packaging already Completed · Blocked: Washing cancelled'
  + ' · Blocked: garment already in a bag. Resume Packaging Confirm or ask the owner'
assert.equal(advanceSummary({ kind: 'completed', advanced: [], blocked: [...blocked], ...changed, scoreFailed: 0,
  skipped: [{ ticketId: 'd', reason: 'already_completed' }, { ticketId: 'e', reason: 'same_garment' }] }, 'In Progress'),
`0 completed · ${blockerText} · 1 skipped · 1 already completed · 1 earlier steps completed · 1 later steps reset to Pending`)
assert.deepEqual(presentStartOrderResult({
  kind: 'completed', advanced: [], blocked: [...blocked], ...changed,
  skippedWithoutTag: 0, skippedSameGarment: 1, skippedStatusChanged: 2,
}), {
  tone: 'error',
  message: `0 advanced · ${blockerText} · 0 skipped without tag · 1 earlier steps completed · 1 later steps reset to Pending`
    + ' · 1 skipped for the same garment · 2 garments changed meanwhile. Refresh and check',
})

console.log('route-sync.dry-test: OK')
