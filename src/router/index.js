import { createRouter, createWebHashHistory } from 'vue-router'
import { useAuthStore } from '@/data/auth/auth.store'
import { STAFF_REGISTER_ROUTE_NAME } from '@/shared/navigation/form-routes'
import { routeAccess } from '@/shared/navigation/route-permission'
import { useCan } from '@/data/auth/use-can'
import { washQueueRoutes } from '@/features/wash-queue/routes'
import { appointmentRoutes } from '@/features/appointments/routes'
import { invoiceRoutes } from '@/features/invoices/routes'
import { customerRoutes } from '@/features/customers/routes'
import { customerPackageRoutes } from '@/features/customer-packages/routes'
import { galleryRoutes } from '@/features/gallery/routes'
import { priceListRoutes } from '@/features/price-list/routes'
import { packageRoutes } from '@/features/packages/routes'
import { issueReportRoutes } from '@/features/issue-reports/routes'
import { orderRoutes } from '@/features/orders/routes'
import { activeOrderRoutes } from '@/features/active-orders/routes'
import { tagScannerRoutes } from '@/features/tag-scanner/routes'
import { jobTicketRoutes } from '@/features/job-tickets/routes'
import { staffRoutes } from '@/features/staff/routes'
import { attendanceRoutes } from '@/features/attendance/routes'
import { orderReportRoutes } from '@/features/order-reports/routes'
import { deliveryTrackingRoutes } from '@/features/delivery-tracking/routes'
import { agentRoutes } from '@/features/agents/routes'
import { laundryItemRoutes } from '@/features/laundry-items/routes'
import { stockTakeRoutes } from '@/features/stock-take/routes'

const routes = [
  ...washQueueRoutes,
  ...appointmentRoutes,
  ...customerRoutes,
  ...invoiceRoutes,
  ...customerPackageRoutes,
  ...galleryRoutes,
  ...priceListRoutes,
  ...packageRoutes,
  ...issueReportRoutes,
  ...orderRoutes,
  ...activeOrderRoutes,
  ...tagScannerRoutes,
  ...jobTicketRoutes,
  ...staffRoutes,
  ...attendanceRoutes,
  ...orderReportRoutes,
  ...deliveryTrackingRoutes,
  ...agentRoutes,
  ...laundryItemRoutes,
  ...stockTakeRoutes,
]

if (import.meta.env.DEV) {
  routes.push({
    path: '/customer-packages/preview',
    name: 'customer-packages-preview',
    component: () => import('@/features/customer-packages/preview/CustomerPackagesPreviewPage.vue'),
    meta: { parent: 'customer-list' },
  })

  routes.push({
    path: '/dev/form-overlay',
    name: 'form-overlay-preview',
    component: () => import('@/app/dev/FormOverlayPreviewPage.vue'),
  })

  routes.push({
    path: '/dev/wash-queue-book',
    name: 'wash-queue-book-preview',
    component: () => import('@/app/dev/WashQueueBookPreviewPage.vue'),
    meta: { public: true },
  })

  routes.push({
    path: '/dev/overlay-frame',
    name: 'overlay-frame-preview',
    component: () => import('@/app/dev/OverlayFramePreviewPage.vue'),
  })
}

routes.push({
  path: '/login',
  name: 'login',
  component: () => import('@/app/auth/LoginPage.vue'),
})

const router = createRouter({
  history: createWebHashHistory(),
  routes,
})

router.beforeEach(async (to) => {
  if (to.meta.public) return true
  if (to.name === 'login' || to.name === STAFF_REGISTER_ROUTE_NAME) return true
  const authStore = useAuthStore()
  await authStore.ready()
  if (authStore.status !== 'signedIn') return { name: 'login', query: { redirect: to.fullPath } }
  // Direct links face the same table as the menu; a denied page sends the role to one it can use.
  const access = routeAccess(useCan(), to, (location) => router.resolve(location), authStore.staff)
  return access === true ? true : { ...access, replace: true }
})

export default router
