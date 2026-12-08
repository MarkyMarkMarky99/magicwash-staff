import type { RouteRecordRaw } from 'vue-router'
import { STAFF_EDIT_ROUTE_NAME, STAFF_PROFILE_ROUTE_NAME, STAFF_REGISTER_ROUTE_NAME } from '@/shared/navigation/form-routes'

export const staffRoutes: RouteRecordRaw[] = [
  {
    path: '/staff',
    name: 'staff-list',
    component: () => import('./pages/StaffListPage.vue'),
    meta: { permission: { method: 'GET', path: '/staff' } },
  },
  {
    path: '/staff/register',
    name: STAFF_REGISTER_ROUTE_NAME,
    component: () => import('./pages/StaffFormPage.vue'),
  },
  {
    path: '/staff/me/qr',
    name: 'staff-my-qr',
    component: () => import('./pages/MyQrPage.vue'),
    meta: { parent: 'staff-list' },
  },
  {
    path: '/staff/:staffId',
    name: STAFF_PROFILE_ROUTE_NAME,
    component: () => import('./pages/StaffProfilePage.vue'),
    meta: { parent: 'staff-list', permission: { method: 'GET', path: '/staff/:staffId' } },
    props: true,
  },
  {
    path: '/staff/:staffId/edit',
    name: STAFF_EDIT_ROUTE_NAME,
    component: () => import('./pages/StaffFormPage.vue'),
    meta: { parent: 'staff-list', permission: { method: 'PATCH', path: '/staff/:staffId' } },
    props: true,
  },
]
