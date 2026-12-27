import type { RouteRecordRaw } from 'vue-router'

export const activeOrderRoutes: RouteRecordRaw[] = [
  { path: '/active-orders', name: 'active-orders', component: () => import('./pages/ActiveOrdersPage.vue'), meta: { permission: { method: 'GET', path: '/active-orders' } } },
]
