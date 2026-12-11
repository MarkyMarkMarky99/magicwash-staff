import assert from 'node:assert/strict'
import type { z } from 'zod'
import { invoiceItemListResponseSchema } from '../../../../../contracts/invoices/invoice-api.schema.js'
import type { InvoiceHeaderPort, InvoiceItemReader, InvoiceItemWriter, PaymentReader } from '../../../../../server/modules/invoices/invoice.service.js'
import type { invoicesRowSchema } from '../../../../../server/sheets/Invoices/Invoices.db-contract.js'
import type { invoiceItemsRowSchema } from '../../../../../server/sheets/InvoiceItems/InvoiceItems.db-contract.js'
import type { paymentsRowSchema } from '../../../../../server/sheets/Payments/Payments.db-contract.js'

const { InvoiceService } = await import('../../../../../server/modules/invoices/invoice.service.js')
const { ApiError } = await import('../../../../../server/shared/http/api-error.js')

type InvoiceRow = Partial<z.infer<typeof invoicesRowSchema>>
type ItemRow = Partial<z.infer<typeof invoiceItemsRowSchema>>
type PaymentRow = Partial<z.infer<typeof paymentsRowSchema>>

const tests: Array<{ name: string; run: () => Promise<void> | void }> = []

function test(name: string, run: () => Promise<void> | void): void {
  tests.push({ name, run })
}

function header(invoiceNumber: string, overrides: InvoiceRow = {}): InvoiceRow {
  return {
    invoice_number: invoiceNumber,
    status: 'ISSUED',
    billing_type: 'ORDER',
    billing_period_start: null,
    billing_period_end: null,
    issued_date: '2026-09-01',
    due_date: '2026-09-30',
    customer_id: 'CUS-001',
    customer: JSON.stringify({ customer_code: 'CUS-001', customer_name: 'Somchai', phone: null, address: null }),
    adjustments: '[]',
    ...overrides,
  }
}

function item(invoiceNumber: string, overrides: ItemRow = {}): ItemRow {
  return {
    invoice_number: invoiceNumber,
    invoice_item_id: 'item0001',
    item_no: 1,
    description: 'Laundry',
    quantity: 2,
    unit: 'KG',
    unit_price: 100,
    adjustments: '[]',
    ...overrides,
  }
}

function payment(invoiceNumber: string, overrides: PaymentRow = {}): PaymentRow {
  return {
    payment_id: 'PAY-001',
    invoice_number: invoiceNumber,
    amount: 50,
    method: 'CASH',
    status: 'VERIFIED',
    created_at: '2026-09-01T10:00:00+07:00',
    created_by: 'staff',
    deleted_at: null,
    ...overrides,
  }
}

function createService(input: {
  invoices?: InvoiceRow[]
  items?: ItemRow[]
  payments?: PaymentRow[]
  onReadPayments?: () => void
  now?: Date
}) {
  const invoiceRepository: InvoiceHeaderPort = {
    readFresh: async () => assert.fail('Unexpected readFresh call'),
    read: async () => input.invoices ?? [],
    append: async (row) => row,
    update: async (_key, row) => row,
  }
  const invoiceItemRepository: InvoiceItemWriter = {
    readFresh: async () => assert.fail('Unexpected readFresh call'),
    deleteByInvoiceNumber: async () => assert.fail('Unexpected deleteByInvoiceNumber call'),
    batchAppend: async (rows) => rows,
  }
  const invoiceItemReader: InvoiceItemReader = { read: async () => input.items ?? [] }
  const paymentRepository: PaymentReader = {
    read: async () => {
      input.onReadPayments?.()
      return input.payments ?? []
    },
  }
  return new InvoiceService({
    invoiceRepository: () => invoiceRepository,
    invoiceItemRepository: () => invoiceItemRepository,
    invoiceItemReader: () => invoiceItemReader,
    paymentRepository: () => paymentRepository,
    now: () => input.now ?? new Date('2026-09-16T00:00:00Z'),
  })
}

test('list assembles source rows, filters, sorts, paginates, and returns the full filtered total', async () => {
  const invoices = [
    header('INV-001', { issued_date: '2026-09-01', customer_id: 'CUS-A', customer: JSON.stringify({ customer_code: 'CUS-A', customer_name: 'A' }) }),
    header('INV-002', { issued_date: '2026-09-02', customer_id: 'CUS-A', customer: JSON.stringify({ customer_code: 'CUS-A', customer_name: 'B' }) }),
    header('INV-003', { issued_date: '2026-09-03', customer_id: 'CUS-B' }),
  ]
  const service = createService({ invoices, items: invoices.map((row) => item(row.invoice_number!)) })
  const result = await service.list({
    keyword: 'INV-', customerId: 'CUS-A', status: 'UNPAID', dateFrom: '2026-09-01', dateTo: '2026-09-30',
    sortBy: 'issuedDate', sortOrder: 'desc', page: '2', perPage: '1',
  })

  assert.equal(result.pagination.total, 2)
  assert.deepEqual(result.pagination, { total: 2, page: 2, perPage: 1, totalPages: 2 })
  assert.deepEqual(result.items.map((row) => row.invoiceNumber), ['INV-001'])
  assert.equal('items' in result.items[0]!, false)
  assert.equal('payments' in result.items[0]!, false)
})

test('detail assembles calculator totals and active payment history from source rows', async () => {
  const service = createService({
    invoices: [header('INV-001', { adjustments: JSON.stringify([{ label: 'VAT', calculation: 'PERCENT', value: 7 }]) })],
    items: [item('INV-001', { adjustments: JSON.stringify([{ label: 'Discount', calculation: 'FIXED', value: -10 }]) })],
    payments: [
      payment('INV-001', { payment_id: 'PAY-1', amount: 100 }),
      payment('INV-001', { payment_id: 'PAY-2', amount: -20 }),
      payment('INV-001', { payment_id: 'PAY-3', amount: 999, status: 'PENDING' }),
      payment('INV-001', { payment_id: 'PAY-4', amount: 999, deleted_at: '2026-09-02T00:00:00+07:00' }),
    ],
  })

  const detail = await service.getById('INV-001')
  assert.equal(detail.subtotal, 180)
  assert.equal(detail.adjustmentTotal, 12.6)
  assert.equal(detail.grandTotal, 192.6)
  assert.equal(detail.paidAmount, 80)
  assert.equal(detail.balanceDue, 112.6)
  assert.equal(detail.status, 'PARTIALLY_PAID')
  assert.deepEqual(detail.payments.map((row) => row.paymentId), ['PAY-1', 'PAY-2', 'PAY-3'])
})

test('status derivation covers pass-through, paid, overdue, partial, and unpaid branches at the Bangkok date boundary', async () => {
  const statuses = [
    header('DRAFT', { status: 'DRAFT' }),
    header('CANCELLED', { status: 'CANCELLED' }),
    header('VOID', { status: 'VOID' }),
    header('PAID'),
    header('OVERDUE', { due_date: '2026-09-15' }),
    header('BOUNDARY', { due_date: '2026-09-16' }),
    header('PARTIAL'),
  ]
  const service = createService({
    invoices: statuses,
    items: statuses.map((row) => item(row.invoice_number!)),
    payments: [payment('PAID', { amount: 200 }), payment('OVERDUE', { amount: 50 }), payment('PARTIAL', { amount: 50 })],
    now: new Date('2026-09-15T17:30:00Z'),
  })

  const result = await service.list({ page: '1', perPage: '20' })
  assert.deepEqual(Object.fromEntries(result.items.map((row) => [row.invoiceNumber, row.status])), {
    DRAFT: 'DRAFT', CANCELLED: 'CANCELLED', VOID: 'VOID', PAID: 'PAID', OVERDUE: 'OVERDUE', BOUNDARY: 'UNPAID', PARTIAL: 'PARTIALLY_PAID',
  })
})

test('all three source reads start before any one read resolves', async () => {
  const started: string[] = []
  const resolvers = new Map<string, (rows: never[]) => void>()
  const pending = (name: string) => new Promise<never[]>((resolve) => { started.push(name); resolvers.set(name, resolve) })
  const invoiceRepository: InvoiceHeaderPort = {
    readFresh: async () => assert.fail('Unexpected readFresh call'),
    read: () => pending('Invoices'),
    append: async (row) => row,
    update: async (_key, row) => row,
  }
  const invoiceItemReader: InvoiceItemReader = { read: () => pending('InvoiceItems') }
  const paymentRepository: PaymentReader = { read: () => pending('Payments') }
  const service = new InvoiceService({
    invoiceRepository: () => invoiceRepository,
    invoiceItemReader: () => invoiceItemReader,
    paymentRepository: () => paymentRepository,
  })

  const result = service.list({ page: '1', perPage: '20' })
  assert.deepEqual(started, ['Invoices', 'InvoiceItems', 'Payments'])
  for (const resolve of resolvers.values()) resolve([])
  assert.equal((await result).pagination.total, 0)
})

test('assembled values match the former view fixture values', async () => {
  const service = createService({
    invoices: [header('INV-001')],
    items: [item('INV-001')],
    payments: [payment('INV-001', { amount: 200 })],
  })
  const detail = await service.getById('INV-001')
  assert.deepEqual(
    { grandTotal: detail.grandTotal, paidAmount: detail.paidAmount, balanceDue: detail.balanceDue, status: detail.status },
    { grandTotal: 200, paidAmount: 200, balanceDue: 0, status: 'PAID' },
  )
})

test('detail returns not found when the source header is absent', async () => {
  const service = createService({})
  await assert.rejects(() => service.getById('INV-MISSING'), (error: unknown) => error instanceof ApiError && error.status === 404)
})

test('detail turns GViz Date(...) cells into contract dates', async () => {
  const service = createService({
    invoices: [header('INV-001', {
      issued_date: 'Date(2026,9,2)',
      due_date: 'Date(2026,9,5)',
      billing_period_start: 'Date(2026,8,1)',
      billing_period_end: 'Date(2026,8,30)',
    } as InvoiceRow)],
    items: [item('INV-001')],
    payments: [payment('INV-001', { paid_at: 'Date(2025,5,16,9,5,0)' } as PaymentRow)],
  })
  const detail = await service.getById('INV-001')
  assert.deepEqual(
    [detail.issuedDate, detail.dueDate, detail.billingPeriodStart, detail.billingPeriodEnd, detail.payments[0]!.paidAt],
    ['2026-10-02', '2026-10-05', '2026-09-01', '2026-09-30', '2025-06-16 09:05:00'],
  )
})

test('invoice item list applies each filter, and combines all filters with AND', async () => {
  const target = {
    invoice_item_id: 'target01', source_order_id: 'ORD-A', sku: 'SKU-A', description: 'Silk dry cleaning',
  }
  const service = createService({
    invoices: [header('INV-001'), header('INV-002', { customer_id: 'CUS-002' })],
    items: [
      item('INV-001', target),
      item('INV-002', { ...target, invoice_item_id: 'customer' }),
      item('INV-001', { ...target, invoice_item_id: 'ordermis', source_order_id: 'ORD-AA' }),
      item('INV-001', { ...target, invoice_item_id: 'skumiss1', sku: 'SKU-AA' }),
      item('INV-001', { ...target, invoice_item_id: 'wordmiss', description: 'Linen pressing' }),
      item('INV-001', { ...target, invoice_item_id: 'TARGET01' }),
    ],
  })
  const filters = {
    customerId: 'CUS-001', orderId: 'ORD-A', sku: 'SKU-A', keyword: 'DRY clean',
    invoiceItemIds: 'target01,customer,ordermis,skumiss1,wordmiss',
  }
  const exclusions = {
    customerId: 'customer', orderId: 'ordermis', sku: 'skumiss1', keyword: 'wordmiss', invoiceItemIds: 'TARGET01',
  }
  const allIds = ['target01', 'customer', 'ordermis', 'skumiss1', 'wordmiss', 'TARGET01']
  for (const key of Object.keys(filters) as Array<keyof typeof filters>) {
    const result = await service.listItems({ [key]: filters[key] })
    assert.deepEqual(new Set(result.items.map((row) => row.invoiceItemId)),
      new Set(allIds.filter((id) => id !== exclusions[key])), key)
  }
  assert.deepEqual((await service.listItems(filters)).items.map((row) => row.invoiceItemId), ['target01'])
})

test('invoice item list sorts by issue date, invoice number, then line number before paginating', async () => {
  const service = createService({
    invoices: [
      header('INV-003'),
      header('INV-002', { issued_date: '2026-09-02' }),
      header('INV-001', { issued_date: 'Date(2026,8,2)' }),
      header('INV-004'),
    ],
    items: [
      item('INV-003', { invoice_item_id: 'oldissue' }),
      item('INV-001', { invoice_item_id: 'lowinvno' }),
      item('INV-002', { invoice_item_id: 'second02', item_no: 2 }),
      item('INV-002', { invoice_item_id: 'first001', item_no: 1 }),
      item('INV-004', { invoice_item_id: 'oldissue2' }),
    ],
    onReadPayments: () => assert.fail('invoice item list must not read payments'),
  })
  const all = await service.listItems({})
  assert.deepEqual(all.items.map((row) => row.invoiceItemId), [
    'first001', 'second02', 'lowinvno', 'oldissue2', 'oldissue',
  ])
  assert.deepEqual(all.pagination, { total: 5, page: 1, perPage: 50, totalPages: 1 })
  const result = await service.listItems({ page: '2', perPage: '2' })
  assert.deepEqual(result.items.map((row) => row.invoiceItemId), ['lowinvno', 'oldissue2'])
  assert.deepEqual(result.pagination, { total: 5, page: 2, perPage: 2, totalPages: 3 })
})

test('invoice item list projects stored line fields and skips lines without an invoice', async () => {
  const service = createService({
    invoices: [header('INV-001')],
    items: [
      item('INV-001', {
        source_order_id: 'ORD-A', source_item_id: 'SOURCE-A', sku: 'SKU-A',
        service_type: 'WASH', subtotal: 190, net_total: 180,
      }),
      item('ORPHAN', { invoice_item_id: 'orphan01' }),
    ],
  })
  const result = await service.listItems({})
  assert.deepEqual(result.items, [{
    invoiceItemId: 'item0001', invoiceNumber: 'INV-001',
    issuedDate: '2026-09-01', customerId: 'CUS-001', sourceOrderId: 'ORD-A', sourceItemId: 'SOURCE-A',
    sku: 'SKU-A', serviceType: 'WASH', description: 'Laundry', unit: 'KG', quantity: 2, unitPrice: 100,
    subtotal: 190, netTotal: 180,
  }])
  assert.deepEqual(invoiceItemListResponseSchema.parse(result.items[0]), result.items[0])
  assert.equal(result.pagination.total, 1)
})

test('invoice item list requires a live issued header and nonblank invoice and line IDs', async () => {
  const service = createService({
    invoices: [
      header(' INV-KEEP ', { status: ' iSsUeD ' as InvoiceRow['status'], deleted_at: ' ' }),
      header('DRAFT', { status: 'DRAFT' }),
      header('CANCELLED', { status: 'CANCELLED' }),
      header('VOID', { status: 'VOID' }),
      header('NO-STATUS', { status: undefined }),
      header('DELETED', { deleted_at: '2026-09-02 10:00:00' }),
      header('  '),
    ],
    items: [
      item('INV-KEEP', { invoice_item_id: '  keep0001  ' }),
      item('DRAFT'),
      item('CANCELLED'),
      item('VOID'),
      item('NO-STATUS'),
      item('DELETED'),
      item('  '),
      item('INV-KEEP', { invoice_item_id: '  ' }),
      item('INV-KEEP', { invoice_item_id: undefined }),
    ],
  })
  const result = await service.listItems({ invoiceItemIds: 'keep0001' })
  assert.equal(result.items[0]?.invoiceNumber, 'INV-KEEP')
  const all = await service.listItems({})
  assert.deepEqual(all.items.map((row) => row.invoiceItemId), ['keep0001'])
  assert.equal(all.pagination.total, 1)
})

test('cycle invoice lines suppress source order IDs in the response and in the order filter', async () => {
  const service = createService({
    invoices: [header('INV-ORDER'), header('INV-CYCLE', { billing_type: 'CYCLE' })],
    items: [
      item('INV-ORDER', { invoice_item_id: 'order001', source_order_id: 'ORD-001' }),
      item('INV-CYCLE', { invoice_item_id: 'cycle001', source_order_id: 'ORD-001' }),
    ],
  })
  const all = await service.listItems({})
  assert.deepEqual(all.items.map(({ invoiceItemId, sourceOrderId }) => [invoiceItemId, sourceOrderId]), [
    ['order001', 'ORD-001'], ['cycle001', null],
  ])
  const filtered = await service.listItems({ orderId: 'ORD-001' })
  assert.deepEqual(filtered.items.map((row) => row.invoiceItemId), ['order001'])
  assert.equal(filtered.pagination.total, 1)
})

test('invoice item ID filter accepts 200 exact IDs and rejects 201, repeated query parameters, and empty entries', async () => {
  const service = createService({ invoices: [header('INV-001')], items: [item('INV-001')] })
  const ids = Array.from({ length: 200 }, (_, index) => `item${String(index + 1).padStart(4, '0')}`)
  const result = await service.listItems({ invoiceItemIds: ids.join(','), perPage: '500' })
  assert.deepEqual(result.items.map((row) => row.invoiceItemId), ['item0001'])
  assert.equal(result.pagination.perPage, 500)
  for (const invoiceItemIds of [[...ids, 'item0201'].join(','), ['item0001', 'item0002'], 'item0001,']) {
    await assert.rejects(() => service.listItems({ invoiceItemIds }),
      (error: unknown) => error instanceof ApiError && error.status === 422)
  }
  await assert.rejects(() => service.listItems({ perPage: '501' }),
    (error: unknown) => error instanceof ApiError && error.status === 422)
})

for (const item of tests) await item.run()
console.log(`${tests.length} invoice read dry tests passed`)
