import assert from 'node:assert/strict'
import type { z } from 'zod'
import { jobTicketAdvanceResponseSchema, jobTicketStartOrderResponseSchema } from '../../../../../contracts/job-tickets/job-ticket-api.schema.js'
import { JobTicketAdvanceService } from '../../../../../server/modules/job-tickets/job-ticket-advance.service.js'
import { JobTicketStartService } from '../../../../../server/modules/job-tickets/job-ticket-start.service.js'
import type { JobTicketTransitionServiceOptions, WorkTransactionAppender } from '../../../../../server/modules/job-tickets/job-ticket-transition.service.js'
import type { jobTicketsRowSchema } from '../../../../../server/sheets/JobTickets/JobTickets.db-contract.js'
import type { SheetRowUpdate } from '../../../../../server/shared/repositories/sheet-repository.contract.js'

type DbRow = z.infer<typeof jobTicketsRowSchema>
type Row = Partial<DbRow>
const tag = '00000012'
const time = '2026-09-23 10:00:00'
const row = (id: string, department: DbRow['department'], step_no: number, status: DbRow['status'], overrides: Row = {}): Row => ({
  id, department, step_no, status, order_id: '123', laundry_item_id: tag, scope: 'ITEM', work_minutes: 12, ...overrides,
})
const target = row('iron', 'Ironing', 3, 'Pending')
const later = row('pack', 'Packaging', 4, 'In Progress', { started_at: time, started_by: 'packer', notes: 'Bag prep' })
const earlier = [
  row('tag', 'Tagging', 1, 'Pending', { laundry_item_id: 12 as unknown as string, order_id: 123 as unknown as string }),
  row('wash', 'Washing', 2, 'In Progress', { started_at: time, started_by: 'washer', scanned_by: 'old', notes: 'Care' }),
]
const pair = (ticketId: string, observedStatus?: 'Pending' | 'In Progress', orderId = '123') =>
  ({ ticketId, orderId, observedStatus })

function setup(first: Row[], second = first, bagged = false) {
  const events: string[] = []
  const writes: Array<ReadonlyArray<SheetRowUpdate<DbRow>>> = []
  const earns: Parameters<WorkTransactionAppender['batchAppend']>[0] = []
  let reads = 0
  const options: JobTicketTransitionServiceOptions = {
    repository: () => ({
      async readFresh() { events.push('tickets'); return reads++ === 0 ? first : second },
      async read(): Promise<never> { throw new Error('unexpected legacy read') },
      async readRaw(): Promise<never> { throw new Error('unexpected raw read') },
      queryBuilder(): never { throw new Error('unexpected query builder') },
      async updateMany(updates) { events.push('write'); writes.push(updates) },
    }),
    bagItemsRepository: () => ({
      async readFresh() {
        events.push('bag-items')
        return bagged ? [{ order_id: 123 as unknown as string, laundry_item_id: 12 as unknown as string }] : []
      },
    }),
    workTransactionRepository: () => ({
      async batchAppend(rows) { events.push('earn'); earns.push(...rows) },
    }),
    now: () => new Date('2026-09-23T03:00:00Z'),
  }
  return {
    async advance(tickets = [pair('iron', 'Pending')], department = 'Ironing', fromStatus = 'In Progress') {
      const response = jobTicketAdvanceResponseSchema.parse(await new JobTicketAdvanceService(options)
        .advance({ tickets, department, fromStatus, scannedBy: 'scanner' }))
      assert.equal(response.kind, 'completed')
      return response
    },
    async start(department = 'Ironing') {
      const response = jobTicketStartOrderResponseSchema.parse(await new JobTicketStartService(options)
        .startOrder({ orderId: '123', department, scannedBy: 'scanner' }))
      assert.equal(response.kind, 'completed')
      return response
    },
    events, writes, earns,
  }
}

const full = setup([...earlier, target, later, { ...later, id: 'other', order_id: '456', status: 'Completed' }])
const completed = await full.advance()
assert.deepEqual(full.events, ['tickets', 'tickets', 'bag-items', 'write', 'earn'])
assert.deepEqual(completed.advanced, [{ ticketId: 'iron', status: 'Completed', laundryItemId: tag,
  startedAt: time, startedBy: 'scanner', completedAt: time }])
assert.deepEqual(completed.autoCompleted, [
  { ticketId: 'tag', department: 'Tagging', laundryItemId: tag },
  { ticketId: 'wash', department: 'Washing', laundryItemId: tag },
])
assert.deepEqual(completed.reset, [{ ticketId: 'pack', department: 'Packaging', laundryItemId: tag }])
assert.deepEqual(full.writes, [[
  { keyValue: 'iron', patch: { status: 'Completed', started_at: time, started_by: 'scanner', completed_at: time, scanned_by: 'scanner', updated_by: 'scanner' } },
  { keyValue: 'tag', patch: { status: 'Completed', started_at: time, completed_at: time, updated_by: 'scanner', notes: 'auto-complete ' + time + ' scanner: Ironing scan' } },
  { keyValue: 'wash', patch: { status: 'Completed', completed_at: time, updated_by: 'scanner', notes: 'Care\nauto-complete ' + time + ' scanner: Ironing scan' } },
  { keyValue: 'pack', patch: { status: 'Pending', started_at: '', started_by: '', completed_at: '', updated_by: 'scanner', notes: 'Bag prep\nreset ' + time + ' scanner: Ironing scan' } },
]])
assert.deepEqual(full.earns.map(({ job_ticket_id, type, minutes, created_by }) =>
  ({ job_ticket_id, type, minutes, created_by })), [{ job_ticket_id: 'iron', type: 'EARN', minutes: 12, created_by: 'scanner' }])

for (const [rows, reason, blockingDepartment] of [
  [[target, row('prior', 'Washing', 2, 'Cancelled')], 'earlier_cancelled', 'Washing'],
  [[target, { ...later, status: 'Completed' }], 'later_completed', 'Packaging'],
] as const) {
  const blocked = setup([...rows])
  assert.deepEqual((await blocked.advance()).blocked, [
    { ticketId: 'iron', laundryItemId: tag, blockedByDepartment: blockingDepartment, reason },
  ])
  assert.deepEqual(blocked.events, ['tickets'])
}

// Folding follows the same rules as Ironing: only its own scan earns minutes.
const washRoute = [
  row('wash', 'Washing', 1, 'Completed'),
  row('fold', 'Folding', 2, 'Pending', { work_minutes: 2 }),
  row('pack', 'Packaging', 3, 'Pending', { work_minutes: 1 }),
]
const folded = setup(washRoute)
await folded.advance([pair('fold', 'Pending')], 'Folding')
assert.deepEqual(folded.earns.map(({ job_ticket_id, minutes }) => [job_ticket_id, minutes]), [['fold', 2]])
const foldingMissed = setup(washRoute)
assert.deepEqual((await foldingMissed.advance([pair('pack', 'Pending')], 'Packaging')).autoCompleted,
  [{ ticketId: 'fold', department: 'Folding', laundryItemId: tag }])
assert.deepEqual(foldingMissed.earns.map(({ job_ticket_id }) => job_ticket_id), ['pack'])
const foldingStarted = await setup(washRoute).start('Folding')
assert.deepEqual(foldingStarted.advanced.map(({ ticketId, status }) => [ticketId, status]), [['fold', 'In Progress']])

for (const observed of [undefined, 'In Progress'] as const) {
  const stale = setup([target])
  assert.deepEqual((await stale.advance([pair('iron', observed)])).skipped, [{ ticketId: 'iron', reason: 'status_changed' }])
  assert.deepEqual(stale.events, ['tickets'])
}
const done = setup([{ ...target, status: 'Completed' }])
assert.deepEqual((await done.advance()).skipped, [{ ticketId: 'iron', reason: 'already_completed' }])
assert.deepEqual(done.events, ['tickets'])

const serial = setup([{ ...target, status: 'In Progress', started_at: 46288.5 as unknown as string, started_by: 'original' }])
const serialResult = await serial.advance([pair('iron', 'In Progress')])
assert.match(serialResult.advanced[0]!.startedAt!, /^\d{4}-\d\d-\d\d 12:00:00$/)
assert.equal(serialResult.advanced[0]!.startedBy, 'original')
assert.deepEqual(serial.events, ['tickets', 'bag-items', 'write', 'earn'])

for (const ids of [['tie', 'iron', 'high'], ['high', 'iron', 'tie']]) {
  const grouped = setup([target, { ...target, id: 'tie' }, { ...target, id: 'high', step_no: 4 }])
  const response = await grouped.advance(ids.map(id => pair(id, 'Pending')))
  assert.deepEqual(response.advanced.map(entry => entry.ticketId), ['iron'])
  assert.deepEqual(response.skipped, ['tie', 'high'].map(ticketId => ({ ticketId, reason: 'same_garment' })))
  assert.equal(grouped.writes[0]!.length, 1)
}
const validated = setup([target, { ...target, id: 'lower', step_no: 2 }, { ...target, id: 'wrong-order' }])
const validatedResult = await validated.advance([pair('lower', 'In Progress'), pair('iron', 'Pending'), pair('wrong-order', 'Pending', '456')])
assert.deepEqual(validatedResult.advanced.map(entry => entry.ticketId), ['iron'])
assert.deepEqual(validatedResult.autoCompleted.map(entry => entry.ticketId), ['lower'])
assert.deepEqual(validatedResult.skipped, [
  { ticketId: 'wrong-order', reason: 'not_found' }, { ticketId: 'lower', reason: 'status_changed' },
])

const fallback = setup([{ ...target, scope: 'ORDER' }, ...earlier])
assert.deepEqual((await fallback.advance()).skipped, [{ ticketId: 'iron', reason: 'status_changed' }])
assert.deepEqual(fallback.events, ['tickets'])
const gated = setup([{ ...target, scope: 'ORDER', status: 'In Progress' }, ...earlier])
assert.deepEqual((await gated.advance()).blocked.map(entry => entry.reason), ['earlier_unfinished'])
assert.deepEqual(gated.events, ['tickets'])

for (const changed of [
  [target, { ...later, status: 'Completed' as const }],
  [target, { ...later, updated_at: time }],
  [target, later, row('added', 'Packaging', 5, 'Completed')],
  [target, later, row('added', 'Packaging', 5, 'Pending')],
  [{ ...target, started_at: time }, later],
  [target],
]) {
  const independent = row('other', 'Ironing', 1, 'In Progress', { laundry_item_id: '00000022' })
  const rechecked = setup([target, later, independent], [...changed, independent])
  const result = await rechecked.advance([pair('iron', 'Pending'), pair('other', 'In Progress')])
  assert.deepEqual(result.skipped, [{ ticketId: 'iron', reason: 'status_changed' }])
  assert.deepEqual(result.advanced.map(entry => entry.ticketId), ['other'])
  assert.deepEqual(result.blocked, [])
  assert.deepEqual(result.reset, [])
  assert.deepEqual(rechecked.events, ['tickets', 'tickets', 'bag-items', 'write', 'earn'])
  assert.deepEqual(rechecked.writes[0]!.map(update => update.keyValue), ['other'])
  assert.deepEqual(rechecked.earns.map(earn => earn.job_ticket_id), ['other'])
}

const bagged = setup([target, later], [target, later], true)
assert.deepEqual((await bagged.advance()).blocked.map(entry => entry.reason), ['bagged'])
assert.deepEqual(bagged.events, ['tickets', 'tickets', 'bag-items'])
const baggedNoReset = setup([target], [target], true)
assert.deepEqual((await baggedNoReset.advance()).blocked.map(entry => entry.reason), ['bagged'])
assert.deepEqual(baggedNoReset.events, ['tickets', 'bag-items'])

const packaging = row('pack-start', 'Packaging', 3, 'Pending')
const sameDeptReset = setup([packaging, later], [packaging, later], true)
assert.deepEqual((await sameDeptReset.start('Packaging')).blocked.map(entry => entry.reason), ['bagged'])
assert.deepEqual(sameDeptReset.events, ['tickets', 'tickets', 'bag-items'])
const forwardPackaging = setup([packaging, ...earlier], [packaging, ...earlier], true)
assert.deepEqual((await forwardPackaging.start('Packaging')).advanced.map(entry => entry.ticketId), ['pack-start'])
assert.deepEqual(forwardPackaging.events, ['tickets', 'bag-items', 'write'])
const onlyPackaging = setup([packaging], [packaging], true)
assert.deepEqual((await onlyPackaging.start('Packaging')).advanced.map(entry => entry.ticketId), ['pack-start'])
assert.deepEqual(onlyPackaging.events, ['tickets', 'write'])

const otherTask = { ...target, id: 'iron-next', step_no: 4 }
const start = setup([...earlier, target, otherTask])
const started = await start.start()
assert.deepEqual(started.advanced.map(entry => entry.ticketId), ['iron'])
assert.equal(started.autoCompleted.length, 2)
assert.equal(started.skippedSameGarment, 1)
assert.deepEqual(start.events, ['tickets', 'bag-items', 'write'])
const changedStart = setup([target, later, otherTask], [target, { ...later, status: 'Completed' }, otherTask])
assert.equal((await changedStart.start()).skippedStatusChanged, 1)
assert.deepEqual(changedStart.events, ['tickets', 'tickets'])

console.log('job-ticket-route-sync.dry-test: OK')
