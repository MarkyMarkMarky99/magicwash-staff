import type { RouteRecordRaw } from 'vue-router'

export const stockTakeRoutes: RouteRecordRaw[] = [
  {
    path: '/stock-take',
    name: 'stock-take-count',
    component: () => import('./pages/StockTakeCountPage.vue'),
    meta: { ownsWorkScan: true, permission: { method: 'GET', path: '/stock-takes' } },
  },
  {
    path: '/stock-take/manage',
    name: 'stock-take-manage',
    component: () => import('./pages/StockTakeManagePage.vue'),
    meta: { parent: 'stock-take-count', permission: { method: 'POST', path: '/stock-takes' } },
  },
]
