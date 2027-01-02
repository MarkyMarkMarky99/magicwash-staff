import type { RouteLoader } from '../shared/http/gateway.types.js'
import { ApiError } from '../shared/http/api-error.js'

export const routeRegistry = {
  contracts: (): ReturnType<RouteLoader> =>
    import('../modules/api-contracts/api-contracts.module.js').then((module) => module.apiContractsRoutes),
  'wash-programs': (): ReturnType<RouteLoader> =>
    import('../modules/wash-programs/wash-programs.module.js').then((module) => module.washProgramsRoutes),
  'wash-products': (): ReturnType<RouteLoader> =>
    import('../modules/wash-products/wash-products.module.js').then((module) => module.washProductsRoutes),
  machines: (): ReturnType<RouteLoader> =>
    import('../modules/machines/machines.module.js').then((module) => module.machinesRoutes),
  'wash-queue': (): ReturnType<RouteLoader> =>
    import('../modules/wash-queue/wash-queue.module.js').then((module) => module.washQueueRoutes),
  attendance: (): ReturnType<RouteLoader> =>
    import('../modules/attendance/attendance.module.js').then((module) => module.attendanceRoutes),
  staff: (): ReturnType<RouteLoader> =>
    import('../modules/staff/staff.module.js').then((module) => module.staffRoutes),
  'customer-auth': (): ReturnType<RouteLoader> =>
    import('../modules/customer-auth/customer-auth.module.js').then((module) => module.customerAuthRoutes),
  'customer-app': (): ReturnType<RouteLoader> =>
    import('../modules/customer-app/customer-app.module.js').then((module) => module.customerAppRoutes),
  'customer-link-requests': (): ReturnType<RouteLoader> =>
    import('../modules/customer-links/customer-links.module.js').then(module => module.customerLinkRequestRoutes),
  'customer-bot': (): ReturnType<RouteLoader> =>
    import('../modules/customer-links/customer-links.module.js').then(module => module.customerBotRoutes),
  'customer-link-telegram': (): ReturnType<RouteLoader> =>
    import('../modules/customer-links/customer-links.module.js').then(module => module.customerLinkTelegramRoutes),
  'invoice-links': (): ReturnType<RouteLoader> =>
    import('../modules/invoice-links/invoice-links.module.js').then((module) => module.invoiceLinkRoutes),
  'delivery-tracking': (): ReturnType<RouteLoader> =>
    import('../modules/delivery-tracking/delivery-tracking.module.js').then(
      (module) => module.deliveryTrackingRoutes,
    ),
  auth: (): ReturnType<RouteLoader> =>
    import('../modules/auth/auth.module.js').then((module) => module.authRoutes),
  appointments: (): ReturnType<RouteLoader> =>
    import('../modules/appointments/appointment.module.js').then((module) => module.appointmentRoutes),
  customers: (): ReturnType<RouteLoader> =>
    import('../modules/customers/customer.module.js').then((module) => module.customerRoutes),
  orders: (): ReturnType<RouteLoader> =>
    import('../modules/orders/order.module.js').then((module) => module.orderRoutes),
  invoices: (): ReturnType<RouteLoader> =>
    import('../modules/invoices/invoice.module.js').then((module) => module.invoiceRoutes),
  'invoice-items': (): ReturnType<RouteLoader> =>
    import('../modules/invoices/invoice.module.js').then((module) => module.invoiceItemRoutes),
  'invoice-drafts': (): ReturnType<RouteLoader> =>
    import('../modules/invoices/invoice.module.js').then((module) => module.invoiceDraftRoutes),
  payments: (): ReturnType<RouteLoader> =>
    import('../modules/payments/payment.module.js').then((module) => module.paymentRoutes),
  'invoice-prints': (): ReturnType<RouteLoader> =>
    import('../modules/invoice-prints/invoice-print.module.js').then(
      (module) => module.invoicePrintRoutes,
    ),
  'laundry-tag-prints': (): ReturnType<RouteLoader> =>
    import('../modules/laundry-tag-prints/laundry-tag-print.module.js').then(
      (module) => module.laundryTagPrintRoutes,
    ),
  'customer-packages': (): ReturnType<RouteLoader> =>
    import('../modules/customer-packages/customer-package.module.js').then(
      (module) => module.customerPackageRoutes,
    ),
  'package-transactions': (): ReturnType<RouteLoader> =>
    import('../modules/customer-packages/package-transaction.module.js').then(
      (module) => module.packageTransactionRoutes,
    ),
  'price-list': (): ReturnType<RouteLoader> =>
    import('../modules/price-list/price-list.module.js').then((module) => module.priceListRoutes),
  items: (): ReturnType<RouteLoader> =>
    import('../modules/items/items.module.js').then((module) => module.itemsRoutes),
  packages: (): ReturnType<RouteLoader> =>
    import('../modules/packages/package.module.js').then((module) => module.packageRoutes),
  'issue-reports': (): ReturnType<RouteLoader> =>
    import('../modules/issue-reports/issue-report.module.js').then((module) => module.issueReportRoutes),
  'order-items': (): ReturnType<RouteLoader> =>
    import('../modules/order-items/order-item.module.js').then((module) => module.orderItemRoutes),
  'order-reports': (): ReturnType<RouteLoader> =>
    import('../modules/order-reports/order-report.module.js').then((module) => module.orderReportRoutes),
  'active-orders': (): ReturnType<RouteLoader> =>
    import('../modules/active-orders/active-order.module.js').then((module) => module.activeOrderRoutes),
  'order-snapshots': (): ReturnType<RouteLoader> =>
    import('../modules/order-snapshots/order-snapshot.module.js').then((module) => module.orderSnapshotRoutes),
  // Collection and order-scoped intake actions share the catch-all function.
  'order-intakes': (): ReturnType<RouteLoader> =>
    import('../modules/order-intakes/order-intake.module.js').then((module) => module.orderIntakeRoutes),
  'work-orders': (): ReturnType<RouteLoader> =>
    import('../modules/work-orders/work-order.module.js').then((module) => module.workOrderRoutes),
  'stock-takes': (): ReturnType<RouteLoader> =>
    import('../modules/stock-takes/stock-take.module.js').then((module) => module.stockTakeRoutes),
  'job-tickets': (): ReturnType<RouteLoader> =>
    import('../modules/job-tickets/job-ticket.module.js').then((module) => module.jobTicketRoutes),
  'work-transactions': (): ReturnType<RouteLoader> =>
    import('../modules/work-transactions/work-transaction.module.js').then((module) => module.workTransactionRoutes),
  'packaging-bags': (): ReturnType<RouteLoader> =>
    import('../modules/packaging-bags/packaging-bag.module.js').then((module) => module.packagingBagRoutes),
  'bag-items': (): ReturnType<RouteLoader> =>
    import('../modules/bag-items/bag-item.module.js').then((module) => module.bagItemRoutes),
  'order-images': (): ReturnType<RouteLoader> =>
    import('../modules/order-images/order-image.module.js').then((module) => module.orderImageRoutes),
  'order-garments': (): ReturnType<RouteLoader> =>
    import('../modules/order-garments/order-garment.module.js').then((module) => module.orderGarmentRoutes),
  'laundry-item-photos': (): ReturnType<RouteLoader> =>
    import('../modules/laundry-item-photos/laundry-item-photo.module.js').then((module) => module.laundryItemPhotoRoutes),
  'laundry-items': (): ReturnType<RouteLoader> =>
    import('../modules/laundry-items/laundry-item.module.js').then((module) => module.laundryItemRoutes),
  'laundry-photos': (): ReturnType<RouteLoader> =>
    import('../modules/laundry-photos/laundry-photo.module.js').then((module) => module.laundryPhotoRoutes),
  'after-photos': (): ReturnType<RouteLoader> =>
    import('../modules/after-photos/after-photo.module.js').then((module) => module.afterPhotoRoutes),
} satisfies Record<string, RouteLoader>

export async function resolveRoute(moduleName: string): ReturnType<RouteLoader> {
  const loader = (routeRegistry as Record<string, RouteLoader>)[moduleName]
  if (loader === undefined) {
    throw ApiError.notFound('Route not found')
  }
  return loader()
}
