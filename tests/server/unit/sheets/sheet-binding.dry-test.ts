import assert from 'node:assert/strict'
import { attendanceDbContract } from '../../../../server/sheets/Attendance/Attendance.db-contract.js'
import { laundryItemPhotosDbContract } from '../../../../server/sheets/LaundryItemPhotos/LaundryItemPhotos.db-contract.js'
import { orderGarmentsDbContract } from '../../../../server/sheets/OrderGarments/OrderGarments.db-contract.js'
import { laundryItemsDbContract } from '../../../../server/sheets/LaundryItems/LaundryItems.db-contract.js'
import { washProgramsDbContract } from '../../../../server/sheets/WashPrograms/WashPrograms.db-contract.js'
import { washProductsDbContract } from '../../../../server/sheets/WashProducts/WashProducts.db-contract.js'
import { machinesDbContract } from '../../../../server/sheets/Machines/Machines.db-contract.js'
import { washQueueDbContract } from '../../../../server/sheets/WashQueue/WashQueue.db-contract.js'
import { bagItemsDbContract } from '../../../../server/sheets/BagItems/BagItems.db-contract.js'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { appointmentsDbContract } from '../../../../server/sheets/Appointments/Appointments.db-contract.js'
import { afterPhotoDbContract } from '../../../../server/sheets/AfterPhoto/AfterPhoto.db-contract.js'
import { customerIdMappingDbContract } from '../../../../server/sheets/CustomerIDMapping/CustomerIDMapping.db-contract.js'
import { customersDbContract } from '../../../../server/sheets/Customers/Customers.db-contract.js'
import { invoiceItemsDbContract } from '../../../../server/sheets/InvoiceItems/InvoiceItems.db-contract.js'
import { invoicesDbContract } from '../../../../server/sheets/Invoices/Invoices.db-contract.js'
import { invoicesViewDbContract } from '../../../../server/sheets/InvoicesView/InvoicesView.db-contract.js'
import { laundryPhotosDbContract } from '../../../../server/sheets/LaundryPhotos/LaundryPhotos.db-contract.js'
import { orderFormDbContract } from '../../../../server/sheets/OrderForm/OrderForm.db-contract.js'
import { orderItemFormsDbContract } from '../../../../server/sheets/OrderItemForms/OrderItemForms.db-contract.js'
import { orderImagesDbContract } from '../../../../server/sheets/OrderImages/OrderImages.db-contract.js'
import { ordersViewDbContract } from '../../../../server/sheets/OrdersView/OrdersView.db-contract.js'
import { paymentsDbContract } from '../../../../server/sheets/Payments/Payments.db-contract.js'
import { priceListDbContract } from '../../../../server/sheets/PriceList/PriceList.db-contract.js'
import { customerPackagesDbContract } from '../../../../server/sheets/CustomerPackages/CustomerPackages.db-contract.js'
import { packageTransactionsDbContract } from '../../../../server/sheets/PackageTransactions/PackageTransactions.db-contract.js'
import { packagesDbContract } from '../../../../server/sheets/Packages/Packages.db-contract.js'
import { issueReportsDbContract } from '../../../../server/sheets/IssueReports/IssueReports.db-contract.js'
import { itemsDbContract } from '../../../../server/sheets/Items/Items.db-contract.js'
import { jobTicketsDbContract } from '../../../../server/sheets/JobTickets/JobTickets.db-contract.js'
import { stockTakesDbContract } from '../../../../server/sheets/StockTakes/StockTakes.db-contract.js'
import { stockTakeEntriesDbContract } from '../../../../server/sheets/StockTakeEntries/StockTakeEntries.db-contract.js'
import { workTransactionsDbContract } from '../../../../server/sheets/WorkTransactions/WorkTransactions.db-contract.js'
import { workRatesDbContract } from '../../../../server/sheets/WorkRates/WorkRates.db-contract.js'
import { credentialsDbContract } from '../../../../server/sheets/Credentials/Credentials.db-contract.js'

const expectedSheetCount = 34
const expectedSheetDirectories = [
  'LaundryItemPhotos',
  'OrderGarments',
  'LaundryItems',
  'BagItems',
  'AfterPhoto',
  'Appointments',
  'Attendance',
  'CustomerPackages',
  'CustomerIDMapping',
  'Customers',
  'InvoiceItems',
  'Invoices',
  'InvoicesView',
  'IssueReports',
  'Items',
  'JobTickets',
  'StockTakes',
  'StockTakeEntries',
  'LaundryPhotos',
  'Machines',
  'OrderForm',
  'OrderImages',
  'OrderItemForms',
  'OrdersView',
  'PackageTransactions',
  'Packages',
  'Payments',
  'PriceList',
  'WashPrograms',
  'WashProducts',
  'WashQueue',
  'WorkRates',
  'WorkTransactions',
  'Credentials',
] as const

const bindings = [
  { name: 'Attendance', contract: attendanceDbContract, expectedSpreadsheetId: 'STAFF_SPREADSHEET_ID', expectedSheetName: 'Attendance' },
  { name: 'Credentials', contract: credentialsDbContract, expectedSpreadsheetId: 'STAFF_SPREADSHEET_ID', expectedSheetName: 'Credentials' },
  { name: 'StockTakes', contract: stockTakesDbContract, expectedSpreadsheetId: 'JOB_TICKETS_SPREADSHEET_ID', expectedSheetName: 'StockTakes' },
  { name: 'StockTakeEntries', contract: stockTakeEntriesDbContract, expectedSpreadsheetId: 'JOB_TICKETS_SPREADSHEET_ID', expectedSheetName: 'StockTakeEntries' },
  { name: 'LaundryItemPhotos', contract: laundryItemPhotosDbContract, expectedSpreadsheetId: 'LAUNDRY_ITEMS_SPREADSHEET_ID', expectedSheetName: 'LaundryItemPhotos' },
  { name: 'OrderGarments', contract: orderGarmentsDbContract, expectedSpreadsheetId: 'LAUNDRY_ITEMS_SPREADSHEET_ID', expectedSheetName: 'OrderGarments' },
  { name: 'LaundryItems', contract: laundryItemsDbContract, expectedSpreadsheetId: 'LAUNDRY_ITEMS_SPREADSHEET_ID', expectedSheetName: 'LaundryItems' },
  { name: 'WashPrograms', contract: washProgramsDbContract, expectedSpreadsheetId: 'JOB_TICKETS_SPREADSHEET_ID', expectedSheetName: 'WashPrograms' },
  { name: 'WashProducts', contract: washProductsDbContract, expectedSpreadsheetId: 'JOB_TICKETS_SPREADSHEET_ID', expectedSheetName: 'WashProducts' },
  { name: 'Machines', contract: machinesDbContract, expectedSpreadsheetId: 'JOB_TICKETS_SPREADSHEET_ID', expectedSheetName: 'Machines' },
  { name: 'WashQueue', contract: washQueueDbContract, expectedSpreadsheetId: 'JOB_TICKETS_SPREADSHEET_ID', expectedSheetName: 'WashQueue' },
  { name: 'BagItems', contract: bagItemsDbContract, expectedSpreadsheetId: 'ORDERS_SPREADSHEET_ID', expectedSheetName: 'BagItems' },
  {
    name: 'WorkTransactions',
    contract: workTransactionsDbContract,
    expectedSpreadsheetId: 'WORK_SPREADSHEET_ID',
    expectedSheetName: 'WorkTransactions',
  },
  {
    name: 'WorkRates',
    contract: workRatesDbContract,
    expectedSpreadsheetId: 'WORK_SPREADSHEET_ID',
    expectedSheetName: 'WorkRates',
  },
  {
    name: 'AfterPhoto',
    contract: afterPhotoDbContract,
    expectedSpreadsheetId: 'AFTER_PHOTOS_SPREADSHEET_ID',
    expectedSheetName: 'after',
  },
  {
    name: 'IssueReports',
    contract: issueReportsDbContract,
    expectedSpreadsheetId: 'ISSUE_REPORTS_SPREADSHEET_ID',
    expectedSheetName: 'IssueReports',
  },
  {
    name: 'Appointments',
    contract: appointmentsDbContract,
    expectedSpreadsheetId: 'APPOINTMENTS_SPREADSHEET_ID',
    expectedSheetName: 'Appointments',
  },
  {
    name: 'CustomerPackages',
    contract: customerPackagesDbContract,
    expectedSpreadsheetId: 'LAUNDRY_PACKAGES_SPREADSHEET_ID',
    expectedSheetName: 'CustomerPackages',
  },
  {
    name: 'CustomerIDMapping',
    contract: customerIdMappingDbContract,
    expectedSpreadsheetId: 'CUSTOMERS_SPREADSHEET_ID',
    expectedSheetName: 'CustomerIDMapping',
  },
  {
    name: 'Customers',
    contract: customersDbContract,
    expectedSpreadsheetId: 'CUSTOMERS_SPREADSHEET_ID',
    expectedSheetName: 'Customers',
  },
  {
    name: 'InvoiceItems',
    contract: invoiceItemsDbContract,
    expectedSpreadsheetId: 'INVOICES_SPREADSHEET_ID',
    expectedSheetName: 'InvoiceItems',
  },
  {
    name: 'Invoices',
    contract: invoicesDbContract,
    expectedSpreadsheetId: 'INVOICES_SPREADSHEET_ID',
    expectedSheetName: 'Invoices',
  },
  {
    name: 'InvoicesView',
    contract: invoicesViewDbContract,
    expectedSpreadsheetId: 'PORTAL_SPREADSHEET_ID',
    expectedSheetName: 'InvoicesView',
  },
  {
    name: 'JobTickets',
    contract: jobTicketsDbContract,
    expectedSpreadsheetId: 'JOB_TICKETS_SPREADSHEET_ID',
    expectedSheetName: 'JobTickets',
  },
  {
    name: 'LaundryPhotos',
    contract: laundryPhotosDbContract,
    expectedSpreadsheetId: 'ORDERS_SPREADSHEET_ID',
    expectedSheetName: 'LaundryPhotos',
  },
  {
    name: 'OrderForm',
    contract: orderFormDbContract,
    expectedSpreadsheetId: 'ORDERS_SPREADSHEET_ID',
    expectedSheetName: 'OrderForm',
  },
  {
    name: 'OrderImages',
    contract: orderImagesDbContract,
    expectedSpreadsheetId: 'ORDERS_SPREADSHEET_ID',
    expectedSheetName: 'OrderImages',
  },
  {
    name: 'OrderItemForms',
    contract: orderItemFormsDbContract,
    expectedSpreadsheetId: 'ORDERS_SPREADSHEET_ID',
    expectedSheetName: 'OrderItemForms',
  },
  {
    name: 'OrdersView',
    contract: ordersViewDbContract,
    expectedSpreadsheetId: 'PORTAL_SPREADSHEET_ID',
    expectedSheetName: 'OrdersView',
  },
  {
    name: 'PackageTransactions',
    contract: packageTransactionsDbContract,
    expectedSpreadsheetId: 'LAUNDRY_PACKAGES_SPREADSHEET_ID',
    expectedSheetName: 'PackageTransactions',
  },
  {
    name: 'Packages',
    contract: packagesDbContract,
    expectedSpreadsheetId: 'LAUNDRY_PACKAGES_SPREADSHEET_ID',
    expectedSheetName: 'Packages',
  },
  {
    name: 'Payments',
    contract: paymentsDbContract,
    expectedSpreadsheetId: 'INVOICES_SPREADSHEET_ID',
    expectedSheetName: 'Payments',
  },
  {
    name: 'PriceList',
    contract: priceListDbContract,
    expectedSpreadsheetId: 'PRICE_LIST_SPREADSHEET_ID',
    expectedSheetName: 'PriceList',
  },
  {
    name: 'Items',
    contract: itemsDbContract,
    expectedSpreadsheetId: 'PRICE_LIST_SPREADSHEET_ID',
    expectedSheetName: 'Items',
  },
] as const

assert.deepEqual(Object.keys(washQueueDbContract.row.shape), [
  'id', 'status', 'photo_url', 'instruction', 'work_minutes', 'loaded_at', 'loaded_by',
  'unloaded_at', 'unloaded_by', 'collected_at', 'collected_by', 'cancelled_at', 'cancelled_by',
  'created_at', 'created_by', 'updated_at', 'updated_by',
  'weight_before_kg', 'weight_after_kg', 'unload_photo_url', 'machine_id', 'tag_code', 'wash_options',
])
assert.deepEqual(washQueueDbContract.writes, { append: true, update: true, delete: false })
assert.deepEqual(invoicesDbContract.writes, { append: true, update: true, delete: false })
assert.deepEqual(invoiceItemsDbContract.writes, { append: true, update: false, delete: true })
assert.deepEqual(washQueueDbContract.audit, { onAppend: ['created_at', 'updated_at'], onUpdate: ['updated_at'] })

assert.deepEqual(Object.keys(machinesDbContract.row.shape), [
  'id', 'type', 'name', 'capacity_kg', 'status', 'sort_order', 'note', 'created_at', 'updated_at',
])
assert.deepEqual(machinesDbContract.writes, { append: false, update: false, delete: false })
assert.equal('audit' in machinesDbContract, false)
assert.ok(machinesDbContract.row.shape.id.safeParse('legacy-id').success)

assert.equal(Object.keys(washQueueDbContract.row.shape).length, 23)
assert.deepEqual(Object.keys(washProductsDbContract.row.shape), [
  'id', 'type', 'name', 'status', 'sort_order', 'note', 'created_at', 'updated_at',
])
assert.deepEqual(washProductsDbContract.writes, { append: false, update: false, delete: false })
assert.equal('audit' in washProductsDbContract, false)

assert.deepEqual(Object.keys(washProgramsDbContract.row.shape), [
  'id', 'program_id', 'program_name', 'step_no', 'step_type', 'products', 'temperature', 'duration', 'status', 'sort_order', 'created_at', 'updated_at',
])
assert.deepEqual(washProgramsDbContract.writes, { append: false, update: false, delete: false })
assert.equal('audit' in washProgramsDbContract, false)

const sheetRoot = fileURLToPath(new URL('../../../../server/sheets/', import.meta.url))
const filesystemSheetDirectories = readdirSync(sheetRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()

assert.equal(filesystemSheetDirectories.length, expectedSheetCount)
assert.deepEqual(filesystemSheetDirectories, [...expectedSheetDirectories].sort())
assert.equal(bindings.length, expectedSheetCount)
assert.deepEqual(
  bindings.map((binding) => binding.name).sort(),
  [...expectedSheetDirectories].sort(),
)

for (const binding of bindings) {
  const actualSpreadsheetId =
    'spreadsheetId' in binding.contract ? binding.contract.spreadsheetId : undefined

  assert.equal(
    actualSpreadsheetId,
    binding.expectedSpreadsheetId,
    `${binding.name} spreadsheetId env binding changed`,
  )
  assert.equal(
    binding.contract.sheetName,
    binding.expectedSheetName,
    `${binding.name} sheetName binding changed`,
  )
}

console.log(`sheet binding dry test passed (${expectedSheetCount} sheets)`)
