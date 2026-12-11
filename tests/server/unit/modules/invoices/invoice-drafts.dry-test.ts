import assert from 'node:assert/strict'
import {
  invoiceDraftApproveResponseSchema,
  invoiceDraftDeleteResponseSchema,
  invoiceDraftWriteResponseSchema,
  invoiceDraftWriteSchema,
} from '../../../../../contracts/invoices/invoice-api.schema.js'
import { invoiceRoutes, invoiceService } from '../../../../../server/modules/invoices/invoice.module.js'
import { InvoiceService, type InvoiceHeaderPort, type InvoiceItemWriter } from '../../../../../server/modules/invoices/invoice.service.js'

type Header = Awaited<ReturnType<InvoiceHeaderPort['readFresh']>>[number]
type Item = Awaited<ReturnType<InvoiceItemWriter['readFresh']>>[number]
const payload = {
  sourceOrderId: 'ORDER-A',
  issuedDate: '2026-11-30',
  dueDate: '2026-12-15',
  customer: { customerCode: 'C1', customerName: 'Test Customer' },
  items: [{ description: 'Jacket', quantity: 2, unitPrice: 50 }],
  adjustments: [{ label: 'Discount', calculation: 'FIXED', value: -5 }],
}
const draftNumber = 'INV261200000043'
const conflictingNumber = 'INV261200000042'
assert.equal(invoiceDraftWriteSchema.safeParse(payload).success, true)
assert.equal(invoiceDraftWriteSchema.safeParse({ ...payload, invoiceNumber: draftNumber }).success, false)
assert.equal(invoiceDraftWriteSchema.safeParse({ ...payload, sourceOrderId: undefined }).success, false)
assert.equal(invoiceDraftWriteSchema.safeParse({ ...payload, items: [{ ...payload.items[0], unitPrice: '50' }] }).success, false)

const headers: Header[] = [{ invoice_number: conflictingNumber, status: 'VOID' }]
let items: Item[] = [{ invoice_number: conflictingNumber, source_order_id: 'ORDER-A' }]
const writes: unknown[] = []
let headerReads = 0
let digits = 41
let itemId = 0
let failRead = false
let failLink = false
const headerRepository: InvoiceHeaderPort = {
  async read() { return headers },
  async readFresh() {
    headerReads += 1
    if (failRead) throw new Error('Fresh read unavailable')
    return headers
  },
  async append(row) {
    writes.push('append header')
    headers.push(row)
  },
  async update(number, patch) {
    writes.push(['update header', number, patch])
    Object.assign(headers.find((row) => row.invoice_number === number)!, patch)
  },
}
const service = new InvoiceService({
  invoiceRepository: () => headerRepository,
  invoiceItemRepository: () => ({
    async readFresh() { return items },
    async batchAppend(rows) {
      writes.push('append items')
      items.push(...rows)
      return rows
    },
    async deleteByInvoiceNumber(number) {
      writes.push(['delete items', number])
      items = items.filter((row) => row.invoice_number !== number)
    },
  }),
  invoiceItemReader: () => ({ read: async () => items }),
  paymentRepository: () => ({ read: async () => [] }),
  orderItemRepository: () => ({ read: async () => [{ id: 'line-other', order_id: 'ORDER-B' }] }),
  orderFormRepository: () => ({
    async update(orderId, patch) {
      writes.push(['link order', orderId, patch])
      if (failLink) throw new Error('Link unavailable')
    },
  }),
  syncInvoiceView: async (number) => {
    writes.push(['sync view', number])
    return { outcome: 'confirmed' }
  },
  now: () => new Date('2026-11-30T17:00:00Z'),
  generateDraftDigits: () => ++digits,
  generateItemId: () => String(++itemId).padStart(8, '0'),
})

await assert.rejects(service.createDraft({
  ...payload,
  items: [{ ...payload.items[0], sourceItemId: 'line-other' }],
}, 'creator'), { status: 422 })
failRead = true
await assert.rejects(service.createDraft(payload, 'creator'), /Fresh read unavailable/)
assert.deepEqual(writes, [])
failRead = false
digits = 41
headerReads = 0

const created = await service.createDraft(payload, 'creator')
assert.deepEqual(invoiceDraftWriteResponseSchema.parse(created), {
  invoiceNumber: draftNumber, status: 'DRAFT', itemCount: 1, itemsTotal: 100, invoiceTotal: 95,
})
assert.equal(headerReads, 2)
assert.deepEqual(writes.splice(0), ['append items', 'append header'])
const draft = headers[1]!
assert.equal(draft.created_by, 'creator')
assert.equal(draft.status, 'DRAFT')
assert.equal(items[1]!.source_order_id, 'ORDER-A')
await assert.rejects(service.createDraft(payload, 'creator'), { status: 409 })
assert.deepEqual(writes, [])

const changed = {
  ...payload, sourceOrderId: 'ORDER-B', dueDate: '2026-12-17',
  customer: { customerCode: 'C2', customerName: 'New Customer' },
  items: [{ description: 'Shirt', quantity: 1, unitPrice: 30, sourceItemId: 'line-other' }],
}
headers[0] = { invoice_number: conflictingNumber, status: ' issued ' as Header['status'] }
items[0]!.source_order_id = 'ORDER-B'
await assert.rejects(service.createDraft(changed, 'creator'), { status: 409 })
await assert.rejects(service.updateDraft(draftNumber, changed, 'editor'), { status: 409 })
await assert.rejects(service.updateDraft(conflictingNumber, payload, 'editor'), { status: 409 })
await assert.rejects(service.deleteDraft(conflictingNumber, 'editor'), { status: 409 })
await assert.rejects(service.deleteDraft('missing', 'editor'), { status: 404 })
assert.deepEqual(writes, [])

headers[0]!.deleted_at = '2026-12-01'
await assert.rejects(service.deleteDraft(conflictingNumber, 'editor'), { status: 404 })
const sameOrder = await service.updateDraft(draftNumber, payload, 'editor')
assert.equal(sameOrder.invoiceNumber, draftNumber)
writes.length = 0
const updated = await service.updateDraft(draftNumber, changed, 'editor')
assert.equal(updated.status, 'DRAFT')
assert.equal(updated.invoiceNumber, draftNumber)
assert.equal(updated.invoiceTotal, 25)
assert.deepEqual(writes.splice(0, 2), [['delete items', draftNumber], 'append items'])
assert.deepEqual(writes.shift(), ['update header', draftNumber, {
  billing_period_start: null,
  billing_period_end: null,
  billing_type: 'ORDER',
  issued_date: changed.issuedDate,
  due_date: changed.dueDate,
  customer_id: 'C2',
  customer: '{"customer_code":"C2","customer_name":"New Customer"}',
  adjustments: '[{"label":"Discount","calculation":"FIXED","value":-5}]',
  updated_by: 'editor',
}])
assert.equal(draft.updated_by, 'editor')
assert.equal(draft.customer_id, 'C2')
assert.equal(draft.due_date, '2026-12-17')
assert.equal(draft.status, 'DRAFT')
assert.deepEqual(items.filter((row) => row.invoice_number === draftNumber).map((row) => [row.description, row.source_order_id]), [['Shirt', 'ORDER-B']])

invoiceService.update = service.update.bind(service)
const patched = await invoiceRoutes.item!.handleRequest({
  method: 'PATCH', headers: {}, body: { status: 'VOID' }, query: {}, params: { id: draftNumber },
  staff: { staffId: 'actor', role: 'admin', email: '', name: '', departments: [] },
})
assert.equal(patched.status, 409)
assert.deepEqual(writes, [])

headers[0]!.deleted_at = null
await assert.rejects(service.approveDraft(draftNumber, 'approver'), { status: 409 })
assert.deepEqual(writes, [])
headers[0]!.status = 'DRAFT'
failLink = true
const partial = await service.approveDraft(draftNumber, 'approver')
assert.deepEqual(partial, { invoiceNumber: draftNumber, status: 'ISSUED', orderLinked: false, viewSynced: false })
assert.deepEqual(writes.splice(0), [
  ['update header', draftNumber, { status: 'ISSUED', issued_date: '2026-12-01', updated_by: 'approver' }],
  ['link order', 'ORDER-B', { invoice_id: draftNumber, updated_by: 'approver' }],
])
failLink = false
const approved = await service.approveDraft(draftNumber, 'approver')
assert.deepEqual(invoiceDraftApproveResponseSchema.parse(approved), {
  invoiceNumber: draftNumber, status: 'ISSUED', orderLinked: true, viewSynced: true,
})
assert.deepEqual(writes.splice(0), [
  ['link order', 'ORDER-B', { invoice_id: draftNumber, updated_by: 'approver' }],
  ['sync view', draftNumber],
])
assert.equal(draft.issued_date, '2026-12-01')
await assert.rejects(service.deleteDraft(draftNumber, 'actor'), { status: 409 })
assert.deepEqual(writes, [])

const deletedDraft = headers[0]!
const retainedItems = structuredClone(items)
assert.equal((await service.getById(conflictingNumber)).status, 'DRAFT')
const result = await service.deleteDraft(conflictingNumber, 'actor')
assert.deepEqual(invoiceDraftDeleteResponseSchema.parse(result), { invoiceNumber: conflictingNumber, deleted: true })
assert.deepEqual(writes.splice(0), [
  ['update header', conflictingNumber, { deleted_at: '2026-12-01 00:00:00', deleted_by: 'actor' }],
])
assert.deepEqual(headers, [deletedDraft, draft])
assert.equal(deletedDraft.status, 'DRAFT')
assert.equal(deletedDraft.deleted_at, '2026-12-01 00:00:00')
assert.equal(deletedDraft.deleted_by, 'actor')
assert.deepEqual(items, retainedItems)
assert.deepEqual((await service.list({})).items.map((row) => row.invoiceNumber), [draftNumber])
assert.deepEqual((await service.list({ orderId: 'ORDER-B', status: 'DRAFT' })).items, [])
await assert.rejects(service.getById(conflictingNumber), { status: 404 })
await assert.rejects(service.updateDraft(conflictingNumber, payload, 'actor'), { status: 404 })
await assert.rejects(service.deleteDraft(conflictingNumber, 'actor'), { status: 404 })
await assert.rejects(service.approveDraft(conflictingNumber, 'actor'), { status: 404 })
await assert.rejects(service.update(conflictingNumber, { status: 'VOID' }, 'actor'), { status: 404 })
assert.equal(writes.length, 0)

// The deleted draft's old order is available, but its number still collides.
draft.status = 'VOID'
digits = 41
headerReads = 0
const replacement = await service.createDraft(changed, 'creator')
assert.equal(replacement.invoiceNumber, 'INV261200000044')
assert.equal(headerReads, 3)
assert.deepEqual(writes.splice(0), ['append items', 'append header'])
assert.deepEqual(items.slice(0, retainedItems.length), retainedItems)
console.log('Invoice drafts dry test passed')
