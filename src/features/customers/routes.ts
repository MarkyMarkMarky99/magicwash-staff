import type { RouteRecordRaw } from 'vue-router'

export const customerRoutes: RouteRecordRaw[] = [
  {
    path: '/customers',
    name: 'customer-list',
    component: () => import('./pages/CustomerListPage.vue'),
    meta: { permission: { method: 'GET', path: '/customers' } },
  },
  {
    path: '/customer-link-requests',
    name: 'customer-link-requests',
    component: () => import('./pages/CustomerLinkRequestsPage.vue'),
    meta: { parent: 'customer-list', permission: { method: 'GET', path: '/customer-link-requests' } },
  },
  {
    path: '/customers/new',
    name: 'customer-create',
    component: () => import('./pages/CustomerFormPage.vue'),
    meta: { parent: 'customer-list', permission: { method: 'POST', path: '/customers' } },
  },
  {
    path: '/customers/:customerId/edit',
    name: 'customer-edit',
    component: () => import('./pages/CustomerFormPage.vue'),
    meta: { parent: 'customer-list', permission: { method: 'PATCH', path: '/customers/:customerId' } },
    props: true,
  },
  {
    path: '/customers/:customerId/:tab?',
    name: 'customer-detail',
    component: () => import('./pages/CustomerDetailPage.vue'),
    meta: { parent: 'customer-list', permission: { method: 'GET', path: '/customers/:customerId' } },
    props: true,
  },
]
