import type { RouteRecordRaw } from 'vue-router'
import { APPOINTMENT_CREATE_ROUTE_NAME } from '@/shared/navigation/form-routes'

export const appointmentRoutes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'appointment-schedule',
    component: () => import('./pages/AppointmentSchedulePage.vue'),
    meta: { permission: { method: 'GET', path: '/appointments' } },
  },
  {
    path: '/pending',
    name: 'appointment-pending',
    component: () => import('./pages/PendingAppointmentsPage.vue'),
    meta: { parent: 'appointment-schedule', permission: { method: 'GET', path: '/appointments' } },
  },
  {
    path: '/new-booking',
    name: APPOINTMENT_CREATE_ROUTE_NAME,
    component: () => import('./pages/CreateAppointmentPage.vue'),
    meta: { permission: { method: 'POST', path: '/appointments' } },
  },
  {
    path: '/reschedule/:appointmentId',
    name: 'appointment-reschedule',
    component: () => import('./pages/RescheduleAppointmentPage.vue'),
    meta: { permission: { method: 'PATCH', path: '/appointments/:appointmentId' } },
    props: true,
  },
  {
    path: '/reschedule',
    redirect: () => ({ name: 'appointment-schedule' }),
  },
]
