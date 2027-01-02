import { approveLinkSchema, linkDecisionSchema, linkedAccountSchema, linkRequestListSchema,
  registerTelegramStaffSchema, unlinkLinkResultSchema } from '../../../contracts/customer-links/customer-links-api.schema.js'
import { invoiceLinkSchema } from '../../../contracts/invoice-links/invoice-links-api.schema.js'
import type { z, ZodSchema } from 'zod'
import { activeOrderRowSchema } from '../../../contracts/active-orders/active-order-api.schema.js'
import { afterPhotoApiContract as afterPhotos, afterPhotoReassignResponseSchema, afterPhotoReassignSchema } from '../../../contracts/after-photos/after-photo-api.schema.js'
import {
  appointmentApiContract as appointments,
  appointmentSheetSyncResponseSchema, reorderAppointmentsRequestSchema, reorderAppointmentsResponseSchema,
} from '../../../contracts/appointments/appointment-api.schema.js'
import { attendanceApiContract as attendance, attendanceDayOffSchema } from '../../../contracts/attendance/attendance-api.schema.js'
import { bagItemApiContract as bagItems } from '../../../contracts/bag-items/bag-item-api.schema.js'
import {
  appendPackageTransactionRequestSchema, appendPackageTransactionResponseSchema,
  createCustomerPackageRequestSchema, createCustomerPackageResponseSchema,
  customerPackageApiContract as customerPackages,
} from '../../../contracts/customer-packages/customer-package-api.schema.js'
import { customerApiContract as customers, customerSheetSyncResponseSchema } from '../../../contracts/customers/customer-api.schema.js'
import {
  createInvoiceResponseSchema, invoiceApiContract as invoices, invoiceItemListQuerySchema,
  invoiceDraftWriteSchema, invoiceDraftWriteResponseSchema, invoiceDraftDeleteResponseSchema, invoiceDraftApproveResponseSchema,
  invoiceItemListResponseSchema, invoicePrintRequestSchema, invoicePrintResponseSchema,
} from '../../../contracts/invoices/invoice-api.schema.js'
import { issueReportApiContract as issueReports } from '../../../contracts/issue-reports/issue-report-api.schema.js'
import { itemsApiContract as items } from '../../../contracts/items/items-api.schema.js'
import {
  jobTicketApiContract as jobTickets, jobTicketDepartmentWorkQuerySchema,
  jobTicketAdvanceRequestSchema, jobTicketAdvanceResponseSchema,
  jobTicketCompleteOrderRequestSchema, jobTicketCompleteOrderResponseSchema,
  jobTicketCompleteOrdersRequestSchema, jobTicketCompleteOrdersResponseSchema,
  jobTicketReopenRequestSchema, jobTicketReopenResponseSchema,
  jobTicketStartOrderRequestSchema, jobTicketStartOrderResponseSchema,
} from '../../../contracts/job-tickets/job-ticket-api.schema.js'
import { laundryItemPhotoApiContract as laundryItemPhotos } from '../../../contracts/laundry-item-photos/laundry-item-photo-api.schema.js'
import { laundryItemApiContract as laundryItems } from '../../../contracts/laundry-items/laundry-item-api.schema.js'
import { laundryItemRegisterRequestSchema, laundryItemRegisterResponseSchema } from '../../../contracts/laundry-items/laundry-item-register-api.schema.js'
import { laundryPhotoApiContract as laundryPhotos, laundryPhotoReassignResponseSchema, laundryPhotoReassignSchema } from '../../../contracts/laundry-photos/laundry-photo-api.schema.js'
import { laundryTagPrintRequestSchema, laundryTagPrintResponseSchema } from '../../../contracts/laundry-tag-prints/laundry-tag-print.schema.js'
import { machinesApiContract as machines } from '../../../contracts/machines/machines-api.schema.js'
import { orderGarmentApiContract as orderGarments } from '../../../contracts/order-garments/order-garment-api.schema.js'
import { orderImageApiContract as orderImages, orderImageCreateRequestSchema } from '../../../contracts/order-images/order-image-api.schema.js'
import {
  orderIntakeApiContract as orderIntakes, orderIntakeApproveSchema, orderIntakeApproveResponseSchema,
  orderIntakeCancelResponseSchema, orderIntakeEmptyBodySchema, orderIntakeGarmentSchema, orderIntakePhotoResponseSchema,
} from '../../../contracts/order-intakes/order-intake-api.schema.js'
import { orderItemApiContract as orderItems, orderItemQuantityReassignResponseSchema, orderItemQuantityReassignSchema } from '../../../contracts/order-items/order-item-api.schema.js'
import { orderReportQuerySchema, orderReportResponseSchema } from '../../../contracts/order-reports/order-report-api.schema.js'
import { orderSnapshotRowSchema } from '../../../contracts/order-snapshots/order-snapshot-api.schema.js'
import { orderApiContract as orders } from '../../../contracts/orders/order-api.schema.js'
import { packageApiContract as packages } from '../../../contracts/packages/package-api.schema.js'
import { packagingBagConfirmRequestSchema, packagingBagConfirmResponseSchema } from '../../../contracts/packaging-bags/packaging-bag-api.schema.js'
import { paymentApiContract as payments } from '../../../contracts/payments/payment-api.schema.js'
import { priceListApiContract as priceList } from '../../../contracts/price-list/price-list-api.schema.js'
import type { httpMethodSchema } from '../../../contracts/shared/api.schema.js'
import { staffApiContract as staff, staffDirectoryEntrySchema } from '../../../contracts/staff/staff-api.schema.js'
import { stockTakeApiContract as stockTakes } from '../../../contracts/stock-takes/stock-take-api.schema.js'
import { washProductsApiContract as washProducts } from '../../../contracts/wash-products/wash-products-api.schema.js'
import { washProgramsApiContract as washPrograms } from '../../../contracts/wash-programs/wash-programs-api.schema.js'
import { washQueueApiContract as washQueue } from '../../../contracts/wash-queue/wash-queue-api.schema.js'
import { workOrderApiContract as workOrders } from '../../../contracts/work-orders/work-order-api.schema.js'
import { workTransactionListQuerySchema, workTransactionListResponseSchema } from '../../../contracts/work-transactions/work-transaction-api.schema.js'

type RouteSchemas = {
  query: ZodSchema | null
  body: ZodSchema | null
  response: ZodSchema | null
}

function route(
  method: z.infer<typeof httpMethodSchema>,
  path: `/${string}`,
  summary: string,
  { query = null, body = null, response = null }: Partial<RouteSchemas> = {},
) {
  return { method, path, summary, query, body, response }
}

export const apiCatalog = [
  route('GET', '/active-orders', 'List unfinished orders with their current stage and job counts.', { response: activeOrderRowSchema.array() }),

  route('GET', '/after-photos', 'List after-service photos.', { query: afterPhotos.query.list, response: afterPhotos.response.list }),
  route('GET', '/after-photos/:id', 'Get an after-service photo by ID.', { response: afterPhotos.response.detail }),
  route('POST', '/after-photos', 'Record an after-service photo.', { body: afterPhotos.request.create, response: afterPhotos.response.create }),
  route('PATCH', '/after-photos/:id', 'Update an after-service photo.', { body: afterPhotos.request.update, response: afterPhotos.response.update }),
  route('POST', '/after-photos/reassign', 'Assign after-service photos to a different order line item.', { body: afterPhotoReassignSchema, response: afterPhotoReassignResponseSchema }),
  route('DELETE', '/after-photos/:id', 'After-service photo deletion is unavailable.'),

  route('GET', '/appointments', 'List appointments.', { query: appointments.query.list, response: appointments.response.list }),
  route('GET', '/appointments/:id', 'Get an appointment by ID.', { response: appointments.response.detail }),
  route('POST', '/appointments', 'Schedule an appointment.', { body: appointments.request.create, response: appointments.response.create }),
  route('PATCH', '/appointments/:id', 'Update an appointment.', { body: appointments.request.update, response: appointments.response.update }),
  route('PATCH', '/appointments/route-order', 'Reorder appointments within a slot or move one to another slot on the same day.', { body: reorderAppointmentsRequestSchema, response: reorderAppointmentsResponseSchema }),
  route('POST', '/appointments/sheet-sync', 'Import appointments booked in LINE and copy appointments back to the sheet. Runs on a schedule.', { response: appointmentSheetSyncResponseSchema }),

  route('GET', '/attendance', 'List attendance records for a week.', { query: attendance.query.list, response: attendance.response.list }),
  route('POST', '/attendance', 'Create an attendance record for a staff member.', { body: attendance.request.create, response: attendance.response.create }),
  route('POST', '/attendance/day-off', 'Book a day off for the caller.', { body: attendanceDayOffSchema, response: attendance.response.create }),
  route('PATCH', '/attendance/:id', 'Update an attendance record.', { body: attendance.request.update, response: attendance.response.update }),
  route('DELETE', '/attendance/:id', 'Cancel an attendance record.'),

  route('GET', '/bag-items', 'List garment assignments for a bag or order.', { query: bagItems.query.list, response: bagItems.response.list }),
  route('POST', '/bag-items', 'Assign a garment to a bag.', { body: bagItems.request.create, response: bagItems.response.create }),
  route('GET', '/contracts', 'List API contracts available to the caller’s role.'),

  route('GET', '/customer-packages', 'List purchased customer packages.', { query: customerPackages.query.list, response: customerPackages.response.list }),
  route('GET', '/customer-packages/:id', 'Get a purchased package and its transactions.', { response: customerPackages.response.detail }),
  route('POST', '/customer-packages', 'Record a package purchase for a customer.', { body: createCustomerPackageRequestSchema, response: createCustomerPackageResponseSchema }),
  route('PATCH', '/customer-packages/:id', 'Direct customer package updates are unavailable.'),

  route('GET', '/customers', 'List customers.', { query: customers.query.list, response: customers.response.list }),
  route('GET', '/customers/:id', 'Get a customer by ID.', { response: customers.response.detail }),
  route('POST', '/customers', 'Register a new customer.', { body: customers.request.create, response: customers.response.create }),
  route('POST', '/customers/sheet-sync', 'Import new LINE customers and copy Supabase customer data back to the sheet.', { response: customerSheetSyncResponseSchema }),
  route('PATCH', '/customers/:id', 'Update a customer’s details.', { body: customers.request.update, response: customers.response.update }),

  route('POST', '/invoice-prints', 'Send an invoice to the printer.', { body: invoicePrintRequestSchema, response: invoicePrintResponseSchema }),
  route('GET', '/customer-link-requests', 'List open account link requests and matching customers.', { response: linkRequestListSchema }),
  route('POST', '/customer-link-requests/:id/approve', 'Approve an account link after verifying the customer.', { body: approveLinkSchema, response: linkDecisionSchema }),
  route('POST', '/customer-link-requests/:id/reject', 'Reject an account link request.', { response: linkDecisionSchema }),
  route('GET', '/customers/:id/linked-accounts', 'List a customer’s verified accounts.', { response: linkedAccountSchema.array() }),
  route('DELETE', '/customers/:id/linked-accounts/:identityId', 'Revoke a customer’s verified account.', { response: unlinkLinkResultSchema }),
  route('POST', '/customer-link-requests/telegram-staff', 'Register an approver’s Telegram account.', { body: registerTelegramStaffSchema, response: registerTelegramStaffSchema }),
  route('GET', '/invoices', 'List invoices.', { query: invoices.query.list, response: invoices.response.list }),
  route('GET', '/invoices/:id', 'Get an invoice with its items and payments.', { response: invoices.response.detail }),
  route('POST', '/invoices', 'Create an invoice.', { body: invoices.request.create, response: createInvoiceResponseSchema }),
  route('GET', '/invoices/:id/link', 'Get the customer-facing link for an invoice.', { response: invoiceLinkSchema }),
  route('PATCH', '/invoices/:id', 'Update an invoice’s status.', { body: invoices.request.update, response: invoices.response.update }),
  route('POST', '/invoice-drafts', 'Create a DRAFT invoice.', { body: invoiceDraftWriteSchema, response: invoiceDraftWriteResponseSchema }),
  route('PUT', '/invoice-drafts/:id', 'Edit a DRAFT invoice.', { body: invoiceDraftWriteSchema, response: invoiceDraftWriteResponseSchema }),
  route('DELETE', '/invoice-drafts/:id', 'Soft-delete a DRAFT invoice.', { response: invoiceDraftDeleteResponseSchema }),
  route('POST', '/invoice-drafts/:id/approve', 'Approve a DRAFT invoice into an issued invoice.', { response: invoiceDraftApproveResponseSchema }),
  route('GET', '/invoice-items', 'List invoice lines across invoices with their IDs.', { query: invoiceItemListQuerySchema, response: invoiceItemListResponseSchema }),

  route('GET', '/issue-reports', 'List reported issues.', { query: issueReports.query.list, response: issueReports.response.list }),
  route('GET', '/issue-reports/:id', 'Get an issue report by ID.', { response: issueReports.response.detail }),
  route('POST', '/issue-reports', 'Report an issue.', { body: issueReports.request.create, response: issueReports.response.create }),
  route('PATCH', '/issue-reports/:id', 'Update an issue report.', { body: issueReports.request.update, response: issueReports.response.update }),

  route('GET', '/items', 'List items in the service catalogue.', { query: items.query.list, response: items.response.list }),
  route('GET', '/items/:id', 'Get a catalogue item by ID.', { response: items.response.detail }),
  route('POST', '/items', 'Create a catalogue item.', { body: items.request.create, response: items.response.create }),
  route('PATCH', '/items/:id', 'Update a catalogue item.', { body: items.request.update, response: items.response.update }),

  route('GET', '/job-tickets', 'List job tickets.', { query: jobTickets.query.list, response: jobTickets.response.list }),
  route('GET', '/job-tickets/:id', 'Get a job ticket by ID.', { response: jobTickets.response.detail }),
  route('GET', '/job-tickets/department-work', 'List job tickets for a department’s work queue.', { query: jobTicketDepartmentWorkQuerySchema, response: jobTickets.response.list }),
  route('PATCH', '/job-tickets/:id', 'Update a job ticket.', { body: jobTickets.request.update, response: jobTickets.response.update }),
  route('POST', '/job-tickets/advance', 'Advance work for a scanned tag in a department.', { body: jobTicketAdvanceRequestSchema, response: jobTicketAdvanceResponseSchema }),
  route('POST', '/job-tickets/complete-order', 'Complete eligible job tickets for one order in a department.', { body: jobTicketCompleteOrderRequestSchema, response: jobTicketCompleteOrderResponseSchema }),
  route('POST', '/job-tickets/complete-orders', 'Complete eligible job tickets for multiple orders in a department.', { body: jobTicketCompleteOrdersRequestSchema, response: jobTicketCompleteOrdersResponseSchema }),
  route('POST', '/job-tickets/reopen', 'Reopen a completed job ticket.', { body: jobTicketReopenRequestSchema, response: jobTicketReopenResponseSchema }),
  route('POST', '/job-tickets/start-order', 'Start eligible job tickets for an order in a department.', { body: jobTicketStartOrderRequestSchema, response: jobTicketStartOrderResponseSchema }),

  route('GET', '/laundry-item-photos', 'List photos of registered garments.', { query: laundryItemPhotos.query.list, response: laundryItemPhotos.response.list }),
  route('GET', '/laundry-item-photos/:id', 'Get a registered garment photo by ID.', { response: laundryItemPhotos.response.detail }),
  route('POST', '/laundry-item-photos', 'Add a photo to a registered garment.', { body: laundryItemPhotos.request.create, response: laundryItemPhotos.response.create }),
  route('PATCH', '/laundry-item-photos/:id', 'Update garment photo details.', { body: laundryItemPhotos.request.update, response: laundryItemPhotos.response.update }),

  route('GET', '/laundry-items', 'List registered garments.', { query: laundryItems.query.list, response: laundryItems.response.list }),
  route('GET', '/laundry-items/:id', 'Get a registered garment by tag ID.', { response: laundryItems.response.detail }),
  route('POST', '/laundry-items', 'Create a record for one tagged garment.', { body: laundryItems.request.create, response: laundryItems.response.create }),
  route('POST', '/laundry-items/register', 'Register a batch of tagged garments with photos.', { body: laundryItemRegisterRequestSchema, response: laundryItemRegisterResponseSchema }),
  route('PATCH', '/laundry-items/:id', 'Update a registered garment.', { body: laundryItems.request.update, response: laundryItems.response.update }),

  route('GET', '/laundry-photos', 'List laundry intake photos.', { query: laundryPhotos.query.list, response: laundryPhotos.response.list }),
  route('GET', '/laundry-photos/:id', 'Get a laundry intake photo by ID.', { response: laundryPhotos.response.detail }),
  route('POST', '/laundry-photos', 'Record a laundry intake photo.', { body: laundryPhotos.request.create, response: laundryPhotos.response.create }),
  route('PATCH', '/laundry-photos/:id', 'Update a laundry intake photo.', { body: laundryPhotos.request.update, response: laundryPhotos.response.update }),
  route('POST', '/laundry-photos/reassign', 'Assign laundry intake photos to a different order line item.', { body: laundryPhotoReassignSchema, response: laundryPhotoReassignResponseSchema }),
  route('DELETE', '/laundry-photos/:id', 'Laundry intake photo deletion is unavailable.'),

  route('POST', '/laundry-tag-prints', 'Send laundry tags to the printer.', { body: laundryTagPrintRequestSchema, response: laundryTagPrintResponseSchema }),
  route('GET', '/machines', 'List washers and dryers.', { query: machines.query.list, response: machines.response.list }),

  route('GET', '/order-garments', 'List garments linked to orders.', { query: orderGarments.query.list, response: orderGarments.response.list }),
  route('GET', '/order-garments/:id', 'Get an order garment link by ID.', { response: orderGarments.response.detail }),
  route('POST', '/order-garments', 'Link a garment to an order.', { body: orderGarments.request.create, response: orderGarments.response.create }),
  route('PATCH', '/order-garments/:id', 'Update an order garment link.', { body: orderGarments.request.update, response: orderGarments.response.update }),

  route('GET', '/order-images', 'List order images.', { query: orderImages.query.list, response: orderImages.response.list }),
  route('GET', '/order-images/:id', 'Get an order image by ID.', { response: orderImages.response.detail }),
  route('POST', '/order-images', 'Record an image for an order.', { body: orderImageCreateRequestSchema, response: orderImages.response.create }),

  route('POST', '/order-intakes', 'Create a pending order intake.', { body: orderIntakes.request.create, response: orderIntakes.response.create }),
  route('POST', '/order-intakes/:orderId/approve', 'Approve a pending order intake.', { body: orderIntakeApproveSchema, response: orderIntakeApproveResponseSchema }),
  route('POST', '/order-intakes/:orderId/cancel', 'Cancel a pending order intake.', { body: orderIntakeEmptyBodySchema, response: orderIntakeCancelResponseSchema }),
  route('POST', '/order-intakes/:orderId/garments', 'Add a garment photo to a pending intake.', { body: orderIntakeGarmentSchema, response: orderIntakePhotoResponseSchema }),
  route('DELETE', '/order-intakes/:orderId/garments/:photoId', 'Remove a garment photo from a pending intake.', { response: orderIntakePhotoResponseSchema }),

  route('GET', '/order-items', 'List order line items.', { query: orderItems.query.list, response: orderItems.response.list }),
  route('GET', '/order-items/:id', 'Get an order line item by ID.', { response: orderItems.response.detail }),
  route('POST', '/order-items', 'Add a line item to an order.', { body: orderItems.request.create, response: orderItems.response.create }),
  route('PATCH', '/order-items/:id', 'Update an order line item.', { body: orderItems.request.update, response: orderItems.response.update }),
  route('POST', '/order-items/reassign-quantities', 'Reassign item quantities between orders.', { body: orderItemQuantityReassignSchema, response: orderItemQuantityReassignResponseSchema }),
  route('DELETE', '/order-items/:id', 'Order line item deletion is unavailable.'),

  route('GET', '/order-reports', 'Summarize orders for a reporting period.', { query: orderReportQuerySchema, response: orderReportResponseSchema }),
  route('GET', '/order-snapshots', 'List live order snapshots.', { response: orderSnapshotRowSchema }),
  route('GET', '/orders', 'List orders.', { query: orders.query.list, response: orders.response.list }),

  route('POST', '/package-transactions', 'Record a credit transaction for a customer package.', { body: appendPackageTransactionRequestSchema, response: appendPackageTransactionResponseSchema }),
  route('GET', '/packages', 'List package offerings.', { query: packages.query.list, response: packages.response.list }),
  route('GET', '/packages/:id', 'Get a package offering by ID.', { response: packages.response.detail }),
  route('POST', '/packages', 'Create a package offering.', { body: packages.request.create, response: packages.response.create }),
  route('PATCH', '/packages/:id', 'Update a package offering.', { body: packages.request.update, response: packages.response.update }),
  route('POST', '/packaging-bags/confirm', 'Confirm bag assignments, weights and packaging completion.', { body: packagingBagConfirmRequestSchema, response: packagingBagConfirmResponseSchema }),

  route('GET', '/payments', 'List payments.', { query: payments.query.list, response: payments.response.list }),
  route('POST', '/payments', 'Record a payment.', { body: payments.request.create, response: payments.response.create }),
  route('PATCH', '/payments/:id', 'Verify or reject a pending payment.', { body: payments.request.update, response: payments.response.update }),
  route('GET', '/price-list', 'List service prices.', { query: priceList.query.list, response: priceList.response.list }),
  route('PATCH', '/price-list/:id', 'Update a price list entry.', { body: priceList.request.update, response: priceList.response.update }),

  route('GET', '/staff', 'List staff records.', { query: staff.query.list, response: staff.response.list }),
  route('GET', '/staff/:id', 'Get a staff record by ID.', { response: staff.response.detail }),
  route('GET', '/staff/directory', 'List staff directory entries.', { response: staffDirectoryEntrySchema }),
  route('GET', '/staff/me', 'Get the caller’s staff record.', { response: staff.response.detail }),
  route('POST', '/staff', 'Register a staff profile for the caller’s Firebase identity.', { body: staff.request.create, response: staff.response.create }),
  route('PATCH', '/staff/:id', 'Update a staff record.', { body: staff.request.update, response: staff.response.update }),

  route('GET', '/stock-takes', 'Get the active stock-take session, if any.', { response: stockTakes.response.active }),
  route('GET', '/stock-takes/report', 'Get the reconciliation report for a stock-take session.', { query: stockTakes.query.report, response: stockTakes.response.report }),
  route('POST', '/stock-takes', 'Open a stock-take session.', { body: stockTakes.request.create, response: stockTakes.response.create }),
  route('POST', '/stock-takes/apply', 'Apply staged stock-take corrections.', { body: stockTakes.request.apply, response: stockTakes.response.apply }),
  route('POST', '/stock-takes/cancel', 'Cancel a stock-take session.', { body: stockTakes.request.cancel, response: stockTakes.response.cancel }),
  route('POST', '/stock-takes/close', 'Close a stock-take session for scanning.', { body: stockTakes.request.close, response: stockTakes.response.close }),
  route('POST', '/stock-takes/finish', 'Finalize a reconciled stock-take session.', { body: stockTakes.request.finish, response: stockTakes.response.finish }),
  route('POST', '/stock-takes/preview', 'Preview and stage stock-take corrections.', { body: stockTakes.request.preview, response: stockTakes.response.preview }),
  route('POST', '/stock-takes/resolutions', 'Record stock-take discrepancy resolutions.', { body: stockTakes.request.resolutions, response: stockTakes.response.resolutions }),
  route('POST', '/stock-takes/scans', 'Record scanned stock-take tags.', { body: stockTakes.request.scans, response: stockTakes.response.scans }),

  route('GET', '/wash-products', 'List wash products.', { query: washProducts.query.list, response: washProducts.response.list }),
  route('GET', '/wash-programs', 'List configured wash programs and their steps.', { query: washPrograms.query.list, response: washPrograms.response.list }),
  route('GET', '/wash-queue', 'List wash queue entries.', { query: washQueue.query.list, response: washQueue.response.list }),
  route('POST', '/wash-queue', 'Add work to a machine’s wash queue.', { body: washQueue.request.create, response: washQueue.response.create }),
  route('PATCH', '/wash-queue/:id', 'Load, unload, collect or cancel a wash queue entry.', { body: washQueue.request.update, response: washQueue.response.update }),

  route('GET', '/work-orders', 'List work orders.', { query: workOrders.query.list, response: workOrders.response.list }),
  route('GET', '/work-orders/:id', 'Get a work order by ID.', { response: workOrders.response.detail }),
  route('POST', '/work-orders', 'Create a work order.', { body: workOrders.request.create, response: workOrders.response.create }),
  route('PATCH', '/work-orders/:id', 'Update a work order.', { body: workOrders.request.update, response: workOrders.response.update }),
  route('GET', '/work-transactions', 'List staff work-point transactions.', { query: workTransactionListQuerySchema, response: workTransactionListResponseSchema }),
]
