import type { RouteRecordRaw } from 'vue-router'
import { CORPORATE_ORDER_CREATE_ROUTE_NAME, ORDER_CREATE_ROUTE_NAME, ORDER_EDIT_ROUTE_NAME, ORDER_INTAKE_CREATE_ROUTE_NAME } from '@/shared/navigation/form-routes'

export const orderRoutes: RouteRecordRaw[] = [
  { path: '/orders', name: 'order-list', component: () => import('./pages/OrderListPage.vue') },
  { path: '/orders/new', name: ORDER_CREATE_ROUTE_NAME, component: () => import('./pages/OrderCreatePage.vue'), meta: { parent: 'order-list' } },
  { path: '/orders/new/corporate/:customerId', name: CORPORATE_ORDER_CREATE_ROUTE_NAME, component: () => import('./pages/CorporateOrderPage.vue'), meta: { parent: 'order-list' } },
  { path: '/orders/new/intake/:customerId', name: ORDER_INTAKE_CREATE_ROUTE_NAME, component: () => import('./pages/OrderIntakePage.vue'), meta: { parent: 'order-list', ownsWorkScan: true } },
  { path: '/orders/:orderId/intake', name: 'order-continue-intake', component: () => import('./pages/OrderIntakePage.vue'), meta: { parent: 'order-list', ownsWorkScan: true } },
  { path: '/orders/:orderId/edit', name: ORDER_EDIT_ROUTE_NAME, component: () => import('./pages/OrderCreatePage.vue'), meta: { parent: 'order-list' } },
  { path: '/orders/:orderId/photos', name: 'order-photo-library', component: () => import('./pages/OrderPhotoLibraryPage.vue'), meta: { parent: 'order-list' }, props: true },
  { path: '/orders/:orderId', name: 'order-detail', component: () => import('./pages/OrderDetailPage.vue'), meta: { parent: 'order-list' }, props: true },
]
