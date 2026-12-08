import type { RouteRecordRaw } from 'vue-router'

export const packageRoutes: RouteRecordRaw[] = [
  {
    path: '/packages',
    name: 'package-list',
    component: () => import('./pages/PackageListPage.vue'),
    meta: { permission: { method: 'GET', path: '/packages' } },
  },
  {
    path: '/packages/new',
    name: 'package-create',
    component: () => import('./pages/PackageFormPage.vue'),
    meta: { parent: 'package-list', permission: { method: 'POST', path: '/packages' } },
  },
  {
    path: '/packages/:packageCode/edit',
    name: 'package-edit',
    component: () => import('./pages/PackageFormPage.vue'),
    meta: { parent: 'package-list', permission: { method: 'PATCH', path: '/packages/:packageCode' } },
    props: true,
  },
]
