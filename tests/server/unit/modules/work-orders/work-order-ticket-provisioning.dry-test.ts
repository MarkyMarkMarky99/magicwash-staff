import assert from 'node:assert/strict'
import type { z } from 'zod'
import { WorkOrderService } from '../../../../../server/modules/work-orders/work-order.service.js'
import { orderFormRowSchema } from '../../../../../server/sheets/OrderForm/OrderForm.db-contract.js'
import type { SheetRepositoryContract } from '../../../../../server/shared/repositories/sheet-repository.contract.js'
import { WriteRejectedError, WriteTransportError } from '../../../../../server/shared/repositories/sheets-api.client.js'

import { resetWorkRatesCache } from '../../../../../server/modules/work-orders/work-rate-lookup.js'

type OrderFormRow = z.infer<typeof orderFormRowSchema>

function orderRow(overrides: Partial<OrderFormRow> = {}): OrderFormRow {
  return {
    id: 'order-1', order_number: '1001', customer_id: 'customer-1', received_date: '2026-09-23',
    due_date: '2026-09-30', service_type: 'WASH', status: 'PENDING', quantity: 2,
    hangers: null, bags: null, hangers_image: null, bags_image: null, form_image: null,
    note: 'Rush', timestamp: '2026-09-23 09:00:00', created_by: 'staff-1', updated_at: null,
    updated_by: null, invoice_id: null, order_name: 'Order one', order_description: null,
    ...overrides,
  }
}

const standardRates = () => [
  { task_code: 'TAG-PHOTO', department: 'Tagging', active: true, minutes: 3 },
  { task_code: 'WSH-STANDARD', department: 'Washing', active: true, minutes: 12 },
  { task_code: 'IRN-STANDARD', department: 'Ironing', active: true, minutes: 5 },
  { task_code: 'FLD-STANDARD', department: 'Folding', active: true, minutes: 2 },
]

function createService(appendError?: Error, workRateError?: Error, scoreError?: Error, staffError?: Error, rateRows: Array<Record<string, unknown>> = standardRates(), garmentSource: 'none' | 'deleted' | 'live' = 'none') {
  resetWorkRatesCache()
  const orderRepository: Pick<SheetRepositoryContract<OrderFormRow>, 'read' | 'append' | 'update'> = {
    async read() { return [orderRow()] },
    async append(row) { return orderRow(row) },
    async update(_id, patch) { return orderRow(patch) },
  }
  const appendCalls: Array<Array<Record<string, unknown>>> = []
  const scoreCalls: Array<Array<Record<string, unknown>>> = []
  const existingRows: Array<{ id: string; order_id: string; laundry_item_id: string | null; department: 'Washing' | 'Tagging' | 'Ironing' | 'Folding' | 'Packaging'; task_code?: string | null; step_no?: number }> = [
    { id: 'WSH-order-1-tag-1', order_id: 'order-1', laundry_item_id: 'tag-1', department: 'Washing', task_code: 'WSIR' },
    { id: 'PCK-order-1-image-1-PCK-WEIGHT-KG', order_id: 'order-1', laundry_item_id: null, department: 'Packaging', task_code: 'PCK-WEIGHT-KG' },
  ]
  const workRateCalls = { getters: 0, reads: 0 }
  const service = new WorkOrderService({
    orderGarmentRepository: () => ({ async read(query) {
      assert.deepEqual(query, { where: { order_id: 'order-1' } })
      return garmentSource === 'none' ? [] : [
        { laundry_item_id: 'TAG00001', orderitem_id: 'line-1', created_by: ' tagger-1 ', deleted_at: garmentSource === 'deleted' ? '2026-10-25 10:00:00' : null },
        { laundry_item_id: 'TAG00002', orderitem_id: 'missing-line', created_by: 'inactive', deleted_at: garmentSource === 'deleted' ? '2026-10-25 10:00:00' : null },
      ]
    } }),
    laundryItemRepository: () => ({ async read(query) {
      assert.equal(garmentSource, 'live')
      assert.deepEqual(query, { where: { customer_id: 'customer-1' } })
      return [{ id: 'TAG00001', image_url: 'https://example.test/registered.jpg' }]
    } }),
    now: () => new Date('2026-10-06T03:00:00Z'),
    staffReader: async () => {
      if (staffError) throw staffError
      return new Map([['tagger@example.test', { staffId: 'tagger-1', email: 'tagger@example.test', name: 'Tagger', role: 'staff' as const, departments: [] }]])
    },
    workTransactionRepository: () => ({ async batchAppend(rows) {
      assert.equal(appendCalls.length, 1)
      scoreCalls.push(rows as Array<Record<string, unknown>>)
      if (scoreError) throw scoreError
      return rows
    } }),
    orderFormRepository: () => orderRepository,
    workRateRepository: () => {
      workRateCalls.getters += 1
      return {
        async read(...args) {
          workRateCalls.reads += 1
          assert.deepEqual(args, [])
          if (workRateError) throw workRateError
          return rateRows
        },
      }
    },
    laundryPhotoRepository: () => ({
      async read() {
        return [
          { order_id: 'order-1', orderitem_id: 'line-1', item_id: 'tag-1', created_by: ' tagger-1 ', image_url: 'https://example.test/tag-1.jpg' },
          { order_id: 'order-1', orderitem_id: 'missing-line', item_id: 'tag-2', created_by: 'legacy@example.test', image_url: '' },
        ]
      },
    }),
    orderItemRepository: () => ({
      async read() {
        return [{ id: 'line-1', order_id: 'order-1', item_id: ' catalog-item-1 ', service_type: 'WSIR', special_instructions: 'Delicate' }]
      },
    }),
    jobTicketRepository: () => ({
      async read() { return existingRows },
      async batchAppend(rows) {
        appendCalls.push(rows as Array<Record<string, unknown>>)
        if (appendError) throw appendError
        return rows
      },
    }),
  })
  return { service, appendCalls, workRateCalls, scoreCalls, existingRows }
}

const successful = createService()
const response = await successful.service.update('order-1', {
  status: 'APPROVED', updatedBy: 'staff-2',
})
assert.equal(response.status, 'APPROVED')
assert.deepEqual(response.ticketProvisioning, {
  ticketsCreated: 6, scoreFailed: 0, skippedGarments: [], failure: null,
})
assert.equal(successful.appendCalls.length, 1)
assert.deepEqual(successful.workRateCalls, { getters: 1, reads: 1 })
assert.deepEqual(successful.appendCalls[0]?.map((row) => row.work_minutes), [3, 5, null, 12, 2, null])
assert.deepEqual(successful.appendCalls[0]?.map((row) => row.item_id), [
  'catalog-item-1', 'catalog-item-1', 'catalog-item-1', null, null, null,
])
assert.deepEqual(successful.appendCalls[0]?.map((row) => [row.laundry_item_id, row.department]), [
  ['tag-1', 'Tagging'], ['tag-1', 'Ironing'], ['tag-1', 'Packaging'], ['tag-2', 'Washing'], ['tag-2', 'Folding'], ['tag-2', 'Packaging'],
])
assert.deepEqual(successful.appendCalls[0]?.map((row) => [row.id, row.task_code]), [
  ['TAG-order-1-tag-1-TAG-PHOTO', 'TAG-PHOTO'],
  ['IRN-order-1-tag-1-IRN-STANDARD', 'IRN-STANDARD'],
  ['PCK-order-1-tag-1-PCK-STANDARD', 'PCK-STANDARD'],
  ['WSH-order-1-tag-2-WSH-STANDARD', 'WSH-STANDARD'],
  ['FLD-order-1-tag-2-FLD-STANDARD', 'FLD-STANDARD'],
  ['PCK-order-1-tag-2-PCK-STANDARD', 'PCK-STANDARD'],
])
assert.ok(successful.appendCalls[0]?.every((row) => !('service_type' in row)))
assert.deepEqual(successful.appendCalls[0]?.map((row) => row.photo_evidence_url), [
  'https://example.test/tag-1.jpg', 'https://example.test/tag-1.jpg', 'https://example.test/tag-1.jpg', null, null, null,
])
assert.ok(successful.appendCalls[0]?.every((row) => row.department !== 'Washing' || row.laundry_item_id !== 'tag-1'))

const freshlySaved = createService()
const freshResult = await freshlySaved.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' }, {
  approvalRows: {
    orderName: 'Walk-in',
    photos: [
      { item_id: '00001234', orderitem_id: 'fresh-line', created_by: 'tagger-1', image_url: 'https://example.test/new.jpg' },
    ],
    lines: [{ id: 'fresh-line', order_id: 'order-1', item_id: '  ', service_type: 'IRON', special_instructions: 'Delicate' }],
  },
})
assert.equal(freshResult.status, 'APPROVED')
assert.equal(freshResult.ticketProvisioning.ticketsCreated, 3)
assert.deepEqual(freshlySaved.appendCalls[0]?.map(row => row.item_id), [null, null, null])
assert.deepEqual(freshlySaved.appendCalls[0]?.map(row => [row.laundry_item_id, row.department, row.photo_evidence_url]), [
  ['00001234', 'Tagging', 'https://example.test/new.jpg'],
  ['00001234', 'Ironing', 'https://example.test/new.jpg'],
  ['00001234', 'Packaging', 'https://example.test/new.jpg'],
])
assert.equal(freshlySaved.scoreCalls[0]?.length, 1)

for (const [error, certainty] of [
  [new WriteRejectedError('APPEND', 'rejected'), 'rejected'],
  [new WriteTransportError('APPEND', 'network'), 'unknown'],
] as const) {
  const failed = createService(error)
  const result = await failed.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' })
  assert.deepEqual(result.ticketProvisioning, {
    ticketsCreated: 0, scoreFailed: 0, skippedGarments: [], failure: { certainty },
  })
  assert.equal(result.status, 'APPROVED')
  assert.equal(failed.scoreCalls.length, 0)
}

const originalConsoleError = console.error
const loggedErrors: unknown[][] = []
console.error = (...args) => { loggedErrors.push(args) }
try {
  const readError = new Error('WorkRates unavailable')
  const failedRates = createService(undefined, readError)
  const result = await failedRates.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' })
  assert.deepEqual(result, response)
  assert.deepEqual(failedRates.workRateCalls, { getters: 1, reads: 1 })
  assert.equal(failedRates.appendCalls.length, 1)
  assert.equal(failedRates.scoreCalls.length, 0)
  assert.deepEqual(failedRates.appendCalls[0], successful.appendCalls[0]?.map((row) => ({
    ...row, work_minutes: null,
  })))
  assert.deepEqual(loggedErrors, [['Failed to read WorkRates', readError]])
} finally {
  console.error = originalConsoleError
}

assert.equal(successful.scoreCalls.length, 1)
const earn = successful.scoreCalls[0]?.[0]
assert.match(String(earn?.id), /^[a-z0-9]{8}$/)
assert.deepEqual(earn, { id: earn?.id, job_ticket_id: 'TAG-order-1-tag-1-TAG-PHOTO', type: 'EARN', minutes: 3, notes: null, created_by: 'tagger-1' })
assert.equal(successful.appendCalls[0]?.[0]?.completed_at, '2026-10-06 10:00:00')
successful.existingRows.push(...successful.appendCalls[0]!.map(row => ({
  id: String(row.id), order_id: String(row.order_id), laundry_item_id: String(row.laundry_item_id),
  department: row.department as typeof successful.existingRows[number]['department'],
  task_code: String(row.task_code),
})))
const reapproval = await successful.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' })
assert.equal(reapproval.ticketProvisioning.ticketsCreated, 0)
assert.equal(reapproval.ticketProvisioning.scoreFailed, 0)
assert.equal(successful.scoreCalls.length, 1)
assert.equal(successful.appendCalls.length, 1)

const legacy = createService()
legacy.existingRows.push(
  { id: 'TAG-order-1-tag-1', order_id: 'order-1', laundry_item_id: 'tag-1', department: 'Tagging', task_code: null },
  { id: 'IRN-order-1-tag-1', order_id: 'order-1', laundry_item_id: 'tag-1', department: 'Ironing', task_code: null },
  { id: 'PCK-order-1-tag-1', order_id: 'order-1', laundry_item_id: 'tag-1', department: 'Packaging', task_code: 'WSIR' },
)
const legacyResult = await legacy.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' })
assert.equal(legacyResult.ticketProvisioning.ticketsCreated, 3)
assert.deepEqual(legacy.appendCalls[0]?.map((row) => row.id), ['WSH-order-1-tag-2-WSH-STANDARD', 'FLD-order-1-tag-2-FLD-STANDARD', 'PCK-order-1-tag-2-PCK-STANDARD'])
assert.equal(legacy.scoreCalls.length, 0)

// A WASH garment provisioned before Folding keeps its two-step route on re-approval.
const beforeFolding = createService()
beforeFolding.existingRows.push(
  { id: 'WSH-order-1-tag-2-WSH-STANDARD', order_id: 'order-1', laundry_item_id: 'tag-2', department: 'Washing', task_code: 'WSH-STANDARD', step_no: 1 },
  { id: 'PCK-order-1-tag-2-PCK-STANDARD', order_id: 'order-1', laundry_item_id: 'tag-2', department: 'Packaging', task_code: 'PCK-STANDARD', step_no: 2 },
)
await beforeFolding.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' })
assert.ok(beforeFolding.appendCalls[0]?.every((row) => row.laundry_item_id !== 'tag-2'))

const numericTag = createService()
numericTag.existingRows.push(
  { id: 'WSH-order-1-00001234-WSH-STANDARD', order_id: 'order-1', laundry_item_id: 1234 as unknown as string, department: 'Washing', task_code: 'WSH-STANDARD', step_no: 1 },
  { id: 'PCK-order-1-00001234-PCK-STANDARD', order_id: 'order-1', laundry_item_id: 1234 as unknown as string, department: 'Packaging', task_code: 'PCK-STANDARD', step_no: 2 },
)
await numericTag.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' }, { approvalRows: {
  orderName: null, photos: [{ item_id: '00001234', orderitem_id: 'w', created_by: 'nobody', image_url: null }],
  lines: [{ id: 'w', order_id: 'order-1', service_type: 'WASH' }],
} })
assert.equal(numericTag.appendCalls.length, 0)

const rateChanged = createService(undefined, undefined, undefined, undefined, [
  { task_code: 'TAG-PHOTO', department: 'Tagging', active: true, minutes: 60 },
  { task_code: 'WSH-STANDARD', department: 'Washing', active: true, minutes: 60 },
  { task_code: 'IRN-STANDARD', department: 'Ironing', active: true, minutes: 60 },
])
rateChanged.existingRows.push(...successful.existingRows.filter((row) => row.id !== 'WSH-order-1-tag-1'))
const rateChangedResult = await rateChanged.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' })
assert.equal(rateChangedResult.ticketProvisioning.ticketsCreated, 0)
assert.equal(rateChanged.appendCalls.length, 0)
assert.equal(rateChanged.scoreCalls.length, 0)

const originalConsoleErrorForRates = console.error
console.error = () => {}
try {
  const duplicateTagRate = createService(undefined, undefined, undefined, undefined, [
    ...standardRates(),
    { task_code: 'TAG-PHOTO', department: 'Tagging', active: true, minutes: 9 },
  ])
  const duplicateResult = await duplicateTagRate.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' })
  assert.equal(duplicateResult.ticketProvisioning.ticketsCreated, 6)
  assert.deepEqual(duplicateTagRate.appendCalls[0]?.map((row) => row.work_minutes), [null, 5, null, 12, 2, null])
  assert.equal(duplicateTagRate.scoreCalls.length, 0)
} finally {
  console.error = originalConsoleErrorForRates
}

const nonApproved = createService()
const nonApprovedResponse = await nonApproved.service.update('order-1', { status: 'RECEIVED', updatedBy: 'staff-2' })
assert.equal(nonApprovedResponse.status, 'RECEIVED')
assert.deepEqual(nonApprovedResponse.ticketProvisioning, {
  ticketsCreated: 0, scoreFailed: 0, skippedGarments: [], failure: null,
})
assert.deepEqual(nonApproved.workRateCalls, { getters: 0, reads: 0 })
assert.equal(nonApproved.appendCalls.length, 0)

console.error = (...args) => { loggedErrors.push(args) }
try {
  loggedErrors.length = 0
  const staffError = new Error('Staff unavailable')
  const failedStaff = createService(undefined, undefined, undefined, staffError)
  const staffResult = await failedStaff.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' })
  assert.equal(staffResult.ticketProvisioning.ticketsCreated, 5)
  assert.equal(staffResult.ticketProvisioning.scoreFailed, 0)
  assert.ok(failedStaff.appendCalls[0]?.every(row => row.department !== 'Tagging'))
  assert.equal(failedStaff.scoreCalls.length, 0)
  const scoreError = new Error('Scores unavailable')
  const failedScore = createService(undefined, undefined, scoreError)
  const scoreResult = await failedScore.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' })
  assert.deepEqual(scoreResult.ticketProvisioning, { ticketsCreated: 6, scoreFailed: 1, skippedGarments: [], failure: null })
  assert.equal(failedScore.appendCalls.length, 1)
  assert.equal(failedScore.scoreCalls.length, 1)
  assert.deepEqual(loggedErrors, [
    ['Failed to read staff list for Tagging', staffError],
    ['Failed to save Tagging scores', scoreError],
  ])
} finally {
  console.error = originalConsoleError
}

const deletedGarments = createService(undefined, undefined, undefined, undefined, standardRates(), 'deleted')
assert.deepEqual((await deletedGarments.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' })).ticketProvisioning, response.ticketProvisioning)
assert.deepEqual(deletedGarments.appendCalls, successful.appendCalls)
const intakeGarments = createService(undefined, undefined, undefined, undefined, standardRates(), 'live')
const intakeResponse = await intakeGarments.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' })
assert.equal(intakeResponse.ticketProvisioning.ticketsCreated, 7)
assert.deepEqual(intakeGarments.appendCalls[0]?.map(row => row.item_id), [
  'catalog-item-1', 'catalog-item-1', 'catalog-item-1', 'catalog-item-1', null, null, null,
])
assert.deepEqual(intakeGarments.appendCalls[0]?.map(row => [row.laundry_item_id, row.department, row.photo_evidence_url]), [
  ['TAG00001', 'Tagging', 'https://example.test/registered.jpg'],
  ['TAG00001', 'Washing', 'https://example.test/registered.jpg'],
  ['TAG00001', 'Ironing', 'https://example.test/registered.jpg'],
  ['TAG00001', 'Packaging', 'https://example.test/registered.jpg'],
  ['TAG00002', 'Washing', null], ['TAG00002', 'Folding', null], ['TAG00002', 'Packaging', null],
])
assert.equal(intakeResponse.ticketProvisioning.ticketsCreated, 7)
intakeGarments.existingRows.push(...intakeGarments.appendCalls[0]!.map(row => ({
  id: String(row.id), order_id: String(row.order_id), laundry_item_id: String(row.laundry_item_id),
  department: row.department as typeof intakeGarments.existingRows[number]['department'], task_code: String(row.task_code),
})))
assert.equal((await intakeGarments.service.update('order-1', { status: 'APPROVED', updatedBy: 'staff-2' })).ticketProvisioning.ticketsCreated, 0)
assert.equal(intakeGarments.appendCalls.length, 1)

console.log('work-order ticket provisioning dry test passed')
