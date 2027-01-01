import assert from 'node:assert/strict'
import { laundryItemPhotosDbContract } from '../../../../server/sheets/LaundryItemPhotos/LaundryItemPhotos.db-contract.js'
import { orderGarmentsDbContract } from '../../../../server/sheets/OrderGarments/OrderGarments.db-contract.js'
import { laundryItemsDbContract } from '../../../../server/sheets/LaundryItems/LaundryItems.db-contract.js'
import { bagItemsDbContract } from '../../../../server/sheets/BagItems/BagItems.db-contract.js'
import { appointmentsDbContract } from '../../../../server/sheets/Appointments/Appointments.db-contract.js'
import { afterPhotoDbContract } from '../../../../server/sheets/AfterPhoto/AfterPhoto.db-contract.js'
import { customerIdMappingDbContract } from '../../../../server/sheets/CustomerIDMapping/CustomerIDMapping.db-contract.js'
import { customersDbContract } from '../../../../server/sheets/Customers/Customers.db-contract.js'
import { invoicesDbContract } from '../../../../server/sheets/Invoices/Invoices.db-contract.js'
import { invoiceItemsDbContract } from '../../../../server/sheets/InvoiceItems/InvoiceItems.db-contract.js'
import { invoicesViewDbContract } from '../../../../server/sheets/InvoicesView/InvoicesView.db-contract.js'
import { laundryPhotosDbContract } from '../../../../server/sheets/LaundryPhotos/LaundryPhotos.db-contract.js'
import { orderFormDbContract } from '../../../../server/sheets/OrderForm/OrderForm.db-contract.js'
import {
  orderItemFormsDbContract,
  orderItemFormsRowSchema,
} from '../../../../server/sheets/OrderItemForms/OrderItemForms.db-contract.js'
import {
  orderImagesDbContract,
  orderImagesRowSchema,
} from '../../../../server/sheets/OrderImages/OrderImages.db-contract.js'
import { ordersViewDbContract } from '../../../../server/sheets/OrdersView/OrdersView.db-contract.js'
import { paymentsDbContract } from '../../../../server/sheets/Payments/Payments.db-contract.js'
import { priceListDbContract } from '../../../../server/sheets/PriceList/PriceList.db-contract.js'
import { itemsDbContract } from '../../../../server/sheets/Items/Items.db-contract.js'
import { customerPackagesDbContract } from '../../../../server/sheets/CustomerPackages/CustomerPackages.db-contract.js'
import { packageTransactionsDbContract } from '../../../../server/sheets/PackageTransactions/PackageTransactions.db-contract.js'
import { packagesDbContract } from '../../../../server/sheets/Packages/Packages.db-contract.js'
import { issueReportsDbContract } from '../../../../server/sheets/IssueReports/IssueReports.db-contract.js'
import { jobTicketsDbContract } from '../../../../server/sheets/JobTickets/JobTickets.db-contract.js'
import { stockTakesDbContract } from '../../../../server/sheets/StockTakes/StockTakes.db-contract.js'
import { stockTakeEntriesDbContract } from '../../../../server/sheets/StockTakeEntries/StockTakeEntries.db-contract.js'
import { workTransactionsDbContract } from '../../../../server/sheets/WorkTransactions/WorkTransactions.db-contract.js'
import { workRatesDbContract } from '../../../../server/sheets/WorkRates/WorkRates.db-contract.js'
import { deriveGVizColumns } from '../../../../server/shared/repositories/utils/gviz-query.builder.js'

interface SheetContractLike {
  row: { shape: Record<string, unknown> }
  primaryKey: string
}

interface ColumnOrderTest {
  name: string
  contract: SheetContractLike
  expected: Record<string, string>
  primaryKeyColumn: string
}

const tests: ColumnOrderTest[] = [
  {
    name: 'LaundryItemPhotos',
    contract: laundryItemPhotosDbContract,
    expected: {
      id: 'A',
      laundry_item_id: 'B',
      order_id: 'C',
      photo_type: 'D',
      image_url: 'E',
      notes: 'F',
      created_at: 'G',
      created_by: 'H',
      updated_at: 'I',
      updated_by: 'J',
      deleted_at: 'K',
      deleted_by: 'L',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'OrderGarments',
    contract: orderGarmentsDbContract,
    expected: {
      id: 'A',
      order_id: 'B',
      laundry_item_id: 'C',
      orderitem_id: 'D',
      notes: 'E',
      status: 'F',
      created_at: 'G',
      created_by: 'H',
      updated_at: 'I',
      updated_by: 'J',
      deleted_at: 'K',
      deleted_by: 'L',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'LaundryItems',
    contract: laundryItemsDbContract,
    expected: {
      id: 'A', customer_id: 'B', item_id: 'C', wash_program: 'D', notes: 'E',
      created_at: 'F', created_by: 'G', updated_at: 'H', updated_by: 'I', deleted_at: 'J', deleted_by: 'K', image_url: 'L',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'BagItems',
    contract: bagItemsDbContract,
    expected: { id: 'A', bag_id: 'B', order_id: 'C', laundry_item_id: 'D', created_at: 'E', created_by: 'F' },
    primaryKeyColumn: 'A',
  },
  {
    name: 'WorkTransactions',
    contract: workTransactionsDbContract,
    expected: {
      id: 'A', job_ticket_id: 'B', type: 'C', minutes: 'D', notes: 'E',
      created_at: 'F', created_by: 'G',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'WorkRates',
    contract: workRatesDbContract,
    expected: {
      task_code: 'A', department: 'B', name_th: 'C', minutes: 'D', active: 'E',
      notes: 'F', created_at: 'G', created_by: 'H', updated_at: 'I', updated_by: 'J',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'AfterPhoto',
    contract: afterPhotoDbContract,
    expected: {
      id: 'A', order_id: 'B', orderitem_id: 'C', item_id: 'D', image_path: 'E', image_url: 'F',
      notes: 'G', created_at: 'H', created_by: 'I', updated_by: 'J', updated_at: 'K',
      checked: 'L', is_active: 'M', file_id: 'N', deleted_at: 'O', deleted_by: 'P',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'IssueReports',
    contract: issueReportsDbContract,
    expected: { IssueReportID: 'A', Title: 'B', Description: 'C', Status: 'D', ScreenshotUrl: 'E', CreatedAt: 'F', CreatedBy: 'G', UpdatedAt: 'H', UpdatedBy: 'I' },
    primaryKeyColumn: 'A',
  },
  {
    name: 'CustomerPackages',
    contract: customerPackagesDbContract,
    expected: {
      id: 'A', customer_id: 'B', package_code: 'C', start_date: 'D', expiry_date: 'E',
      service_day: 'F', time_slot: 'G', invoice_id: 'H', notes: 'I', created_at: 'J',
      created_by: 'K', updated_at: 'L', updated_by: 'M', deleted_at: 'N', deleted_by: 'O',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'OrderForm',
    contract: orderFormDbContract,
    expected: {
      id: 'A',
      order_number: 'B',
      customer_id: 'C',
      received_date: 'D',
      due_date: 'E',
      service_type: 'F',
      status: 'G',
      quantity: 'H',
      hangers: 'I',
      bags: 'J',
      hangers_image: 'K',
      bags_image: 'L',
      form_image: 'M',
      note: 'N',
      timestamp: 'O',
      created_by: 'P',
      updated_at: 'Q',
      updated_by: 'R',
      invoice_id: 'S',
      order_name: 'T',
      order_description: 'U',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'OrderItemForms',
    contract: orderItemFormsDbContract,
    expected: {
      id: 'A', order_id: 'B', item_id: 'C', description: 'D', quantity: 'E', price: 'F',
      credits_used: 'G', timestamp: 'H', category: 'I', service_type: 'J',
      special_instructions: 'K', created_by: 'L', updated_at: 'M', updated_by: 'N',
      invoice_item_id: 'O',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'OrderImages',
    contract: orderImagesDbContract,
    expected: {
      id: 'A', customer_id: 'B', delivery_id: 'C', order_id: 'D', image_type: 'E',
      image_path: 'F', notes: 'G', quantity: 'H', created_at: 'I', created_by: 'J',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'Appointments',
    contract: appointmentsDbContract,
    expected: {
      AppointmentID: 'A',
      CustomerID: 'B',
      AppointmentType: 'C',
      AppointmentDate: 'D',
      TimeSlot: 'E',
      Status: 'F',
      Address: 'G',
      PickupOrderID: 'H',
      DeliveryOrderID: 'I',
      Notes: 'J',
      CreatedAt: 'K',
      UpdatedAt: 'L',
      CreatedBy: 'M',
      UpdatedBy: 'N',
      ServiceTier: 'O',
      DeletedAt: 'P',
      DeletedBy: 'Q',
      Vehicle: 'R',
      RouteOrder: 'S',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'CustomerIDMapping',
    contract: customerIdMappingDbContract,
    expected: { CustomerLabel: 'A', CustomerID: 'B' },
    primaryKeyColumn: 'A',
  },
  {
    name: 'Customers',
    contract: customersDbContract,
    expected: {
      Timestamp: 'A',
      CustomerID: 'B',
      CustomerIndex: 'C',
      CustomerName: 'D',
      Phone: 'E',
      Address: 'F',
      Location: 'G',
      RegisteredDate: 'H',
      Facebook: 'I',
      Line: 'J',
      Whatsapp: 'K',
      Email: 'L',
      CustomerType: 'M',
      Source: 'N',
      ScheduledDays: 'O',
      LastVisitDate: 'P',
      PreferredContactMethod: 'Q',
      UpdatedAt: 'R',
      UpdatedBy: 'S',
      DeletedAt: 'T',
      PriceGroup: 'U',
    },
    primaryKeyColumn: 'B',
  },
  {
    name: 'Invoices',
    contract: invoicesDbContract,
    expected: {
      invoice_number: 'A',
      status: 'B',
      billing_type: 'C',
      billing_period_start: 'D',
      billing_period_end: 'E',
      issued_date: 'F',
      due_date: 'G',
      customer_id: 'H',
      customer: 'I',
      adjustments: 'J',
      created_by: 'K',
      created_at: 'L',
      updated_at: 'M',
      updated_by: 'N',
      deleted_at: 'O',
      deleted_by: 'P',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'InvoiceItems',
    contract: invoiceItemsDbContract,
    expected: {
      invoice_number: 'A',
      invoice_item_id: 'B',
      item_no: 'C',
      source_order_id: 'D',
      source_item_id: 'E',
      sku: 'F',
      service_type: 'G',
      description: 'H',
      quantity: 'I',
      unit: 'J',
      unit_price: 'K',
      subtotal: 'L',
      adjustments: 'M',
      net_total: 'N',
    },
    primaryKeyColumn: 'B',
  },
  {
    name: 'StockTakes',
    contract: stockTakesDbContract,
    expected: { id: 'A', status: 'B', opened_at: 'C', opened_by: 'D', closed_at: 'E', closed_by: 'F', applied_at: 'G', applied_by: 'H', notes: 'I' },
    primaryKeyColumn: 'A',
  },
  {
    name: 'StockTakeEntries',
    contract: stockTakeEntriesDbContract,
    expected: { id: 'A', stock_take_id: 'B', kind: 'C', order_id: 'D', laundry_item_id: 'E', bag_id: 'F', department: 'G', status: 'H', resolution: 'I', reason: 'J', job_ticket_id: 'K', plan_state: 'L', baseline: 'M', patch: 'N', created_at: 'O', created_by: 'P', updated_at: 'Q' },
    primaryKeyColumn: 'A',
  },
  {
    name: 'JobTickets',
    contract: jobTicketsDbContract,
    expected: {
      id: 'A', order_id: 'B', laundry_item_id: 'C', scope: 'D', task_code: 'E',
      department: 'F', step_no: 'G', customer_id: 'H', order_name: 'I', due_date: 'J',
      special_instructions: 'K', notes: 'L', status: 'M', started_at: 'N', completed_at: 'O',
      scanned_by: 'P', photo_evidence_url: 'Q', created_at: 'R', created_by: 'S',
      updated_at: 'T', updated_by: 'U', deleted_at: 'V', deleted_by: 'W', work_minutes: 'X', started_by: 'Y',
      item_id: 'Z',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'LaundryPhotos',
    contract: laundryPhotosDbContract,
    expected: {
      id: 'A',
      order_id: 'B',
      orderitem_id: 'C',
      item_id: 'D',
      image_path: 'E',
      image_url: 'F',
      notes: 'G',
      timestamp: 'H',
      created_by: 'I',
      updated_by: 'J',
      updated_at: 'K',
      checked: 'L',
      is_active: 'M',
      file_id: 'N',
      deleted_at: 'O',
      deleted_by: 'P',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'Payments',
    contract: paymentsDbContract,
    expected: {
      payment_id: 'A',
      invoice_number: 'B',
      amount: 'C',
      method: 'D',
      status: 'E',
      paid_at: 'F',
      reference: 'G',
      proof_url: 'H',
      slip_data: 'I',
      notes: 'J',
      created_at: 'K',
      created_by: 'L',
      updated_at: 'M',
      updated_by: 'N',
      deleted_at: 'O',
      deleted_by: 'P',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'OrdersView',
    contract: ordersViewDbContract,
    expected: {
      order_id: 'A',
      customer_id: 'B',
      order_number: 'C',
      invoice_number: 'D',
      received_date: 'E',
      due_date: 'F',
      service_type: 'G',
      status: 'H',
      quantity: 'I',
      note: 'J',
      items_json: 'K',
      synced_at: 'L',
      created_at: 'M',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'InvoicesView',
    contract: invoicesViewDbContract,
    expected: {
      invoiceNumber: 'A',
      status: 'B',
      billingType: 'C',
      billingPeriodStart: 'D',
      billingPeriodEnd: 'E',
      issuedDate: 'F',
      dueDate: 'G',
      customerId: 'H',
      customerJson: 'I',
      itemsJson: 'J',
      adjustmentsJson: 'K',
      paymentsJson: 'L',
      subtotal: 'M',
      adjustmentTotal: 'N',
      grandTotal: 'O',
      paidAmount: 'P',
      balanceDue: 'Q',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'PackageTransactions',
    contract: packageTransactionsDbContract,
    expected: {
      id: 'A', customer_package_id: 'B', customer_id: 'C', type: 'D', reference_source: 'E',
      reference_id: 'F', credit_change: 'G', notes: 'H', created_at: 'I', created_by: 'J',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'Packages',
    contract: packagesDbContract,
    expected: {
      package_code: 'A', name: 'B', eligible_service: 'C', included_credit: 'D', price: 'E',
      notes: 'F', created_at: 'G', created_by: 'H', updated_at: 'I', updated_by: 'J',
      deleted_at: 'K', deleted_by: 'L',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'PriceList',
    contract: priceListDbContract,
    expected: {
      id: 'A',
      item_code: 'B',
      category: 'C',
      subcategory: 'D',
      itemtype: 'E',
      variant: 'F',
      display_name_th: 'G',
      display_name_en: 'H',
      service_type: 'I',
      price_group: 'J',
      unit: 'K',
      price: 'L',
      credit_eligible: 'M',
      effective_from: 'N',
      effective_to: 'O',
      active: 'P',
      image_url: 'Q',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'Items',
    contract: itemsDbContract,
    expected: {
      id: 'A', item_code: 'B', category: 'C', subcategory: 'D', itemtype: 'E',
      variant: 'F', display_name_th: 'G', display_name_en: 'H', active: 'I', image_url: 'J', criteria: 'K',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'OrderItemForms',
    contract: orderItemFormsDbContract,
    expected: {
      id: 'A',
      order_id: 'B',
      item_id: 'C',
      description: 'D',
      quantity: 'E',
      price: 'F',
      credits_used: 'G',
      timestamp: 'H',
      category: 'I',
      service_type: 'J',
      special_instructions: 'K',
      created_by: 'L',
      updated_at: 'M',
      updated_by: 'N',
      invoice_item_id: 'O',
    },
    primaryKeyColumn: 'A',
  },
  {
    name: 'OrderImages',
    contract: orderImagesDbContract,
    expected: {
      id: 'A',
      customer_id: 'B',
      delivery_id: 'C',
      order_id: 'D',
      image_type: 'E',
      image_path: 'F',
      notes: 'G',
      quantity: 'H',
      created_at: 'I',
      created_by: 'J',
    },
    primaryKeyColumn: 'A',
  },
]

for (const test of tests) {
  const columns = deriveGVizColumns(test.contract.row)

  assert.deepEqual(columns, test.expected, `${test.name} column order changed`)
  assert.ok(
    Object.prototype.hasOwnProperty.call(test.contract.row.shape, test.contract.primaryKey),
    `${test.name} primary key is not a row field`,
  )
  assert.equal(
    columns[test.contract.primaryKey],
    test.primaryKeyColumn,
    `${test.name} primary-key column changed`,
  )
}

assert.deepEqual(orderItemFormsDbContract.writes, {
  append: true,
  update: true,
  delete: false,
})
assert.equal('valueInput' in orderItemFormsDbContract, false)
assert.deepEqual(orderItemFormsDbContract.audit, {
  onAppend: ['timestamp'],
  onUpdate: ['updated_at'],
})

const expectedOrderImagesColumns = [
  'id',
  'customer_id',
  'delivery_id',
  'order_id',
  'image_type',
  'image_path',
  'notes',
  'quantity',
  'created_at',
  'created_by',
] as const

assert.equal(orderImagesDbContract.row, orderImagesRowSchema)
assert.deepEqual(Object.keys(orderImagesRowSchema.shape), [...expectedOrderImagesColumns])

const nullableOrderImagesRow = Object.fromEntries(
  expectedOrderImagesColumns.map((column) => [
    column,
    column === 'id' || column === 'order_id' ? 'value' : null,
  ]),
)
assert.equal(
  orderImagesRowSchema.safeParse(nullableOrderImagesRow).success,
  true,
  'nullable OrderImages columns must accept null while id and order_id remain strings',
)

for (const column of expectedOrderImagesColumns) {
  const missingColumn = { ...nullableOrderImagesRow }
  delete (missingColumn as Record<string, unknown>)[column]
  assert.equal(
    orderImagesRowSchema.safeParse(missingColumn).success,
    false,
    `${column} must be required rather than optional`,
  )
}

const legacyOrderImagesRow = {
  id: 'image-1',
  customer_id: 'customer-1',
  delivery_id: 'delivery-1',
  order_id: 'order-1',
  image_type: 'legacy-custom-type',
  image_path: 'OrderForm_Images/verbatim/path.jpg',
  notes: 'legacy note',
  quantity: 2.75,
  created_at: '2026-08-30 10:00:00',
  created_by: 'staff-1',
}
assert.deepEqual(orderImagesRowSchema.parse(legacyOrderImagesRow), legacyOrderImagesRow)
assert.equal(
  orderImagesRowSchema.safeParse({ ...legacyOrderImagesRow, quantity: '2.75' }).success,
  false,
  'quantity must remain a decimal number in kilograms, not a string',
)
assert.equal(orderImagesDbContract.primaryKey, 'id')
assert.equal(orderImagesDbContract.sheetName, 'OrderImages')
assert.equal(orderImagesDbContract.spreadsheetId, 'ORDERS_SPREADSHEET_ID')
assert.deepEqual(orderImagesDbContract.writes, {
  append: true,
  update: false,
  delete: false,
})
assert.equal('valueInput' in orderImagesDbContract, false)

const legacyOrderItemRow = {
  id: '',
  order_id: 'order-1',
  item_id: null,
  description: 'ผ้าห่ม legacy',
  quantity: 0,
  price: null,
  credits_used: null,
  timestamp: null,
  category: 'ซักรีด',
  service_type: 'legacy-service-spelling',
  special_instructions: null,
  created_by: 'staff-1',
  updated_at: null,
  updated_by: null,
  invoice_item_id: null,
}
assert.deepEqual(orderItemFormsRowSchema.parse(legacyOrderItemRow), legacyOrderItemRow)

console.log(`${tests.length} column-order dry tests passed`)
