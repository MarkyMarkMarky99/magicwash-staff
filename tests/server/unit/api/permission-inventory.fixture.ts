// Each line is a method, route pattern, and the expected employee roles.
export const routeInventory = `
DELETE /after-photos/:id -
DELETE /attendance/:id -
DELETE /invoice-drafts/:id billing
DELETE /laundry-photos/:id -
DELETE /order-intakes/:id/garments/:id intake
DELETE /order-items/:id -
GET /active-orders intake,customer_service,delivery,billing
GET /after-photos staff,intake,customer_service,delivery,billing
GET /after-photos/:id staff,intake,customer_service,delivery,billing
GET /appointments staff,intake,customer_service,delivery,billing
GET /appointments/:id staff,intake,customer_service,delivery,billing
GET /attendance staff,intake,customer_service,delivery,billing
GET /auth/me exempt
GET /bag-items staff,intake,customer_service,delivery,billing
GET /contracts staff,intake,customer_service,delivery,billing
GET /customer-packages customer_service,billing
GET /customer-packages/:id customer_service,billing
GET /customers intake,customer_service,delivery,billing
GET /customers/:id intake,customer_service,delivery,billing
GET /delivery-tracking/:id exempt
GET /invoice-items customer_service,billing
GET /invoices customer_service,billing
GET /invoices/:id customer_service,billing
GET /issue-reports staff,intake,customer_service,delivery,billing
GET /issue-reports/:id staff,intake,customer_service,delivery,billing
GET /items staff,intake,customer_service,delivery,billing
GET /items/:id staff,intake,customer_service,delivery,billing
GET /job-tickets staff,intake,customer_service,delivery,billing
GET /job-tickets/:id staff,intake,customer_service,delivery,billing
GET /job-tickets/department-work staff,intake,customer_service,delivery,billing
GET /laundry-item-photos staff,intake,customer_service,delivery,billing
GET /laundry-item-photos/:id staff,intake,customer_service,delivery,billing
GET /laundry-items staff,intake,customer_service,delivery,billing
GET /laundry-items/:id staff,intake,customer_service,delivery,billing
GET /laundry-photos staff,intake,customer_service,delivery,billing
GET /laundry-photos/:id staff,intake,customer_service,delivery,billing
GET /machines staff,intake,customer_service,delivery,billing
GET /order-garments staff,intake,customer_service,delivery,billing
GET /order-garments/:id staff,intake,customer_service,delivery,billing
GET /order-images staff,intake,customer_service,delivery,billing
GET /order-images/:id staff,intake,customer_service,delivery,billing
GET /order-items intake,customer_service,delivery,billing
GET /order-items/:id intake,customer_service,delivery,billing
GET /order-reports -
GET /order-snapshots intake,customer_service,delivery,billing
GET /orders intake,customer_service,delivery,billing
GET /packages intake,customer_service,billing
GET /packages/:id intake,customer_service,billing
GET /payments customer_service,billing
GET /portal/customers/:id exempt
GET /portal/invoices exempt
GET /portal/orders exempt
GET /price-list intake,customer_service,billing
GET /staff staff,intake,customer_service,delivery,billing
GET /staff/:id staff,intake,customer_service,delivery,billing
GET /staff/directory staff,intake,customer_service,delivery,billing
GET /staff/me staff,intake,customer_service,delivery,billing
GET /stock-takes -
GET /stock-takes/report -
GET /wash-products staff,intake,customer_service,delivery,billing
GET /wash-programs staff,intake,customer_service,delivery,billing
GET /wash-queue -
GET /work-orders intake,customer_service,delivery,billing
GET /work-orders/:id intake,customer_service,delivery,billing
GET /work-transactions staff,intake,customer_service,delivery,billing
PATCH /after-photos/:id intake
PATCH /appointments/:id customer_service,delivery
PATCH /appointments/route-order customer_service,delivery
PATCH /attendance/:id -
PATCH /customer-packages/:id -
PATCH /customers/:id -
PATCH /invoices/:id -
PATCH /issue-reports/:id -
PATCH /items/:id -
PATCH /job-tickets/:id staff,intake,customer_service,delivery
PATCH /laundry-item-photos/:id intake
PATCH /laundry-items/:id intake
PATCH /laundry-photos/:id intake
PATCH /order-garments/:id intake
PATCH /order-items/:id intake
PATCH /packages/:id -
PATCH /payments/:id -
PATCH /price-list/:id -
PATCH /staff/:id -
PATCH /wash-queue/:id -
PATCH /work-orders/:id intake,customer_service
POST /after-photos intake
POST /after-photos/reassign intake
POST /appointments customer_service,delivery
POST /appointments/sheet-sync customer_service,delivery
POST /attendance -
POST /attendance/day-off staff,intake,customer_service,delivery
POST /auth/key-session exempt
POST /auth/staff-key exempt
POST /bag-items staff,intake,customer_service,delivery
POST /customer-packages -
POST /customers intake,customer_service
POST /customers/sheet-sync customer_service,delivery
POST /invoice-drafts billing
POST /invoice-drafts/:id/approve -
POST /invoice-prints -
POST /invoices -
POST /issue-reports staff,intake,customer_service,delivery
POST /items -
POST /job-tickets/advance staff,intake,customer_service,delivery
POST /job-tickets/complete-order staff,intake,customer_service,delivery
POST /job-tickets/complete-orders staff,intake,customer_service,delivery
POST /job-tickets/reopen -
POST /job-tickets/start-order staff,intake,customer_service,delivery
POST /laundry-item-photos intake
POST /laundry-items intake
POST /laundry-items/register intake
POST /laundry-photos intake
POST /laundry-photos/reassign intake
POST /laundry-tag-prints intake
POST /order-garments intake
POST /order-images intake
POST /order-intakes intake
POST /order-intakes/:id/approve intake
POST /order-intakes/:id/cancel intake
POST /order-intakes/:id/garments intake
POST /order-items intake
POST /order-items/reassign-quantities intake
POST /package-transactions customer_service
POST /packages -
POST /packaging-bags/confirm staff,intake,customer_service,delivery
POST /payments -
POST /staff -
POST /stock-takes -
POST /stock-takes/apply -
POST /stock-takes/cancel -
POST /stock-takes/close -
POST /stock-takes/finish -
POST /stock-takes/preview -
POST /stock-takes/resolutions -
POST /stock-takes/scans -
POST /wash-queue -
POST /work-orders intake
PUT /invoice-drafts/:id billing
`.trim().split('\n').map(line => {
  const [method, path, grant] = line.split(' ')
  return { method, path, grant }
})

// Routes added to the API before the permission export grants them; empty while the export is current.
export const pendingPermissionExport = new Set<string>()

// Handler slots that dispatch on request.params.id internally.
export const handlerAliases: Readonly<Record<string, readonly string[]>> = {
  'GET /delivery-tracking': [],
  'GET /portal': [],
  'GET /portal/:id': ['/portal/orders', '/portal/invoices'],
  'GET /auth/:id': ['/auth/me'],
  'GET /staff/:id': ['/staff/:id', '/staff/directory', '/staff/me'],
  'POST /attendance/:id': ['/attendance/day-off'],
  'POST /order-items/:id': ['/order-items/reassign-quantities'],
  'GET /stock-takes/:id': ['/stock-takes/report'],
  'POST /stock-takes/:id': ['/stock-takes/scans', '/stock-takes/close', '/stock-takes/cancel', '/stock-takes/resolutions', '/stock-takes/preview', '/stock-takes/finish', '/stock-takes/apply'],
  'GET /job-tickets/:id': ['/job-tickets/:id', '/job-tickets/department-work'],
  'POST /job-tickets/:id': ['/job-tickets/reopen', '/job-tickets/complete-order', '/job-tickets/complete-orders', '/job-tickets/start-order', '/job-tickets/advance'],
  'POST /packaging-bags/:id': ['/packaging-bags/confirm'],
  'POST /laundry-items/:id': ['/laundry-items/register'],
  'POST /laundry-photos/:id': ['/laundry-photos/reassign'],
  'POST /after-photos/:id': ['/after-photos/reassign'],
}
