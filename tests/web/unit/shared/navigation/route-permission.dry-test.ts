import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createPinia, setActivePinia } from 'pinia'
import { computed } from 'vue'
import { employeeRoles } from '@contracts/staff/staff-api.schema'
import { useAuthStore } from '@/data/auth/auth.store'
import { createMemoryHistory, createRouter, type RouteLocationRaw, type RouteRecordRaw } from 'vue-router'
import { can } from '@shared/permissions/permission-table'
import { LANDING_LOCATIONS, landingFor, routeAccess, routeAllowed, routePermission } from '@/shared/navigation/route-permission'
import { activeOrderRoutes } from '@/features/active-orders/routes'
import { agentRoutes } from '@/features/agents/routes'
import { appointmentRoutes } from '@/features/appointments/routes'
import { attendanceRoutes } from '@/features/attendance/routes'
import { customerPackageRoutes } from '@/features/customer-packages/routes'
import { customerRoutes } from '@/features/customers/routes'
import { deliveryTrackingRoutes } from '@/features/delivery-tracking/routes'
import { invoiceRoutes } from '@/features/invoices/routes'
import { issueReportRoutes } from '@/features/issue-reports/routes'
import { jobTicketRoutes } from '@/features/job-tickets/routes'
import { laundryItemRoutes } from '@/features/laundry-items/routes'
import { orderReportRoutes } from '@/features/order-reports/routes'
import { orderRoutes } from '@/features/orders/routes'
import { packageRoutes } from '@/features/packages/routes'
import { priceListRoutes } from '@/features/price-list/routes'
import { staffRoutes } from '@/features/staff/routes'
import { stockTakeRoutes } from '@/features/stock-take/routes'
import { tagScannerRoutes } from '@/features/tag-scanner/routes'
import { washQueueRoutes } from '@/features/wash-queue/routes'

// The gallery routes import their page component statically, which Node cannot load.
const routes: RouteRecordRaw[] = [
  ...washQueueRoutes, ...appointmentRoutes, ...customerRoutes, ...invoiceRoutes, ...customerPackageRoutes,
  ...priceListRoutes, ...packageRoutes, ...issueReportRoutes, ...orderRoutes, ...activeOrderRoutes,
  ...tagScannerRoutes, ...jobTicketRoutes, ...staffRoutes, ...attendanceRoutes, ...orderReportRoutes,
  ...deliveryTrackingRoutes, ...agentRoutes, ...laundryItemRoutes, ...stockTakeRoutes,
]
const router = createRouter({ history: createMemoryHistory(), routes })
const resolve = (location: RouteLocationRaw) => router.resolve(location)
const canFor = (role: string | null) => (method: string, path: string) => can(role, method, path)

// Route meta is filled from the route params.
const edit = router.resolve('/customers/abc/edit')
assert.deepEqual(routePermission(edit), { method: 'PATCH', path: '/customers/abc' })
assert.deepEqual(routePermission(router.resolve('/orders/ORD-1')), { method: 'GET', path: '/work-orders/ORD-1' })
assert.deepEqual(routePermission(router.resolve('/departments/washing')), { method: 'GET', path: '/job-tickets/department-work' })
assert.equal(routePermission(router.resolve('/agents')), null, 'chat pages sit outside the webapp table')

// Every page that is not public, a redirect or on this short list names the API call it needs.
const withoutPermission = new Set(['agent-list', 'direct-chat', 'team-agent-chat', 'secretary-agent-target', 'personal-assignments',
  'agent-chat', 'staff-register', 'staff-my-qr', 'tag-scanner-prototype'])
for (const record of router.getRoutes()) {
  if (record.redirect || record.meta.public) continue
  const name = String(record.name ?? record.path)
  assert.equal(record.meta.permission !== undefined || withoutPermission.has(name), true, `route ${name} needs meta.permission`)
}

// Menu filtering: the same check the nav sidebar runs for each entry.
const menu = ['/', '/customers', '/orders', '/active-orders', '/customer-packages', '/invoices', '/price-list', '/issue-reports', '/staff',
  '/wash-queue', '/departments/washing', '/stock-take']
const scope = (role: string | null, departments = ['Washing']) => role === null ? null : { role, departments }
const visible = (role: string | null, departments?: string[]) =>
  menu.filter((path) => routeAllowed(canFor(role), resolve(path), scope(role, departments)))
assert.deepEqual(visible('admin'), menu)
assert.deepEqual(visible('staff'), ['/', '/issue-reports', '/staff', '/departments/washing'])
assert.deepEqual(visible('intake'), ['/', '/customers', '/orders', '/active-orders', '/price-list', '/issue-reports', '/staff', '/departments/washing'])
assert.deepEqual(visible('customer_service'), ['/', '/customers', '/orders', '/active-orders', '/customer-packages', '/invoices', '/price-list', '/issue-reports', '/staff', '/departments/washing'])
assert.deepEqual(visible('delivery'), ['/', '/customers', '/orders', '/active-orders', '/issue-reports', '/staff', '/departments/washing'])
assert.deepEqual(visible(null), [], 'no role: no table page')
assert.equal(routeAllowed(canFor('billing'), resolve('/active-orders'), scope('billing')), true)

// Guard: direct links face the same table, and a denied page lands on one the role can use.
assert.deepEqual(routePermission(resolve('/active-orders')), { method: 'GET', path: '/active-orders' })
assert.deepEqual(routeAccess(canFor('staff'), resolve('/active-orders'), resolve, scope('staff')), { name: 'appointment-schedule' })
assert.equal(routeAccess(canFor('staff'), resolve('/departments/washing'), resolve, scope('staff')), true)
assert.deepEqual(routeAccess(canFor('staff'), resolve('/customers'), resolve, scope('staff')), { name: 'appointment-schedule' })
assert.deepEqual(routeAccess(canFor('staff'), resolve('/customers/new'), resolve, scope('staff')), { name: 'appointment-schedule' })
assert.equal(routeAccess(canFor('intake'), resolve('/customers/new'), resolve, scope('intake')), true)
assert.deepEqual(routeAccess(canFor('delivery'), resolve('/customers/new'), resolve, scope('delivery')), { name: 'appointment-schedule' }, 'delivery cannot create customers')
assert.equal(routeAccess(canFor('customer_service'), resolve('/invoices'), resolve, scope('customer_service')), true)
assert.deepEqual(routeAccess(canFor('intake'), resolve('/invoices'), resolve, scope('intake')), { name: 'appointment-schedule' })
assert.deepEqual(routeAccess(canFor('delivery'), resolve('/stock-take/manage'), resolve, scope('delivery')), { name: 'appointment-schedule' })
assert.deepEqual(routeAccess(canFor('staff'), resolve('/wash-queue'), resolve, scope('staff')), { name: 'appointment-schedule' })
assert.equal(routeAccess(canFor('admin'), resolve('/wash-queue'), resolve, scope('admin')), true)
assert.equal(routeAccess(canFor('staff'), resolve('/agents'), resolve, scope('staff')), true, 'pages without a requirement stay open')
assert.equal(routeAccess(canFor('intake'), resolve('/orders/new/intake/C1'), resolve, scope('intake')), true)
assert.deepEqual(routeAccess(canFor('customer_service'), resolve('/orders/new/intake/C1'), resolve, scope('customer_service')), { name: 'appointment-schedule' })

// Landing falls through the list and ends at a page that needs nothing.
assert.deepEqual(landingFor(canFor('staff'), resolve, scope('staff')), { name: 'appointment-schedule' })
assert.deepEqual(landingFor(() => false, resolve, null), { name: 'agent-list' })
assert.deepEqual(landingFor((method, path) => method === 'GET' && path === '/attendance', resolve, scope('staff')), { name: 'attendance' })
for (const location of LANDING_LOCATIONS) {
  assert.notEqual(resolve(location).matched.length, 0, 'every landing location is a real route')
}

const sidebar = readFileSync(new URL('../../../../../src/shared/components/NavSidebar.vue', import.meta.url), 'utf8')
const sidebarDepartments = sidebar.match(/const departmentEntries = \[[\s\S]*?const visibleDepartments = [^\r\n]*/)?.[0]
assert.ok(sidebarDepartments)
assert.match(sidebar, /v-for="entry in visibleDepartments"/)
function departmentMenu(role: string, assigned: string[]): string[] {
  const allowed = (path: string) => routeAllowed(canFor(role), resolve(path), scope(role, assigned))
  return new Function('computed', 'allowed', sidebarDepartments + '\nreturn visibleDepartments.value.map(entry => entry.path)')(computed, allowed)
}
assert.deepEqual(departmentMenu('admin', []), ['/wash-queue', '/departments/washing', '/departments/drycleaning',
  '/departments/ironing', '/departments/folding', '/departments/packaging', '/departments/logistics', '/stock-take'])
assert.deepEqual(departmentMenu('staff', ['DryCleaning', 'Logistics']), ['/departments/drycleaning', '/departments/logistics'])
assert.deepEqual(departmentMenu('staff', ['Folding']), ['/departments/folding'])
assert.deepEqual(departmentMenu('staff', []), [])
for (const path of ['/departments/logistics', '/departments/logistics/O1', '/departments/packaging/O1']) {
  assert.deepEqual(routeAccess(canFor('staff'), resolve(path), resolve, scope('staff')), { name: 'appointment-schedule' })
  assert.equal(routeAccess(canFor('admin'), resolve(path), resolve, scope('admin', [])), true)
}
assert.equal(routeAccess(canFor('staff'), resolve('/departments/logistics/O1'), resolve, scope('staff', ['Logistics'])), true)
assert.equal(routeAccess(canFor('staff'), resolve('/departments/packaging/O1'), resolve, scope('staff', ['Packaging'])), true)
assert.deepEqual(landingFor((_, path) => path === '/job-tickets/department-work', resolve, scope('staff', ['DryCleaning'])),
  { name: 'department-work', params: { department: 'drycleaning' } })
const chatRouter = createRouter({
  history: createMemoryHistory(),
  routes: agentRoutes.map(record => record.component ? { ...record, component: {} } : record),
})
setActivePinia(createPinia())
const auth = useAuthStore()
auth.ready = async () => {}
auth.status = 'signedIn'
auth.staff = { staffId: 'S1', name: 'Arya', email: 'arya@example.test', role: 'admin', departments: [] }

await chatRouter.push('/agents/personal/S2')
assert.equal(chatRouter.currentRoute.value.fullPath, '/agents/secretary/S2')
assert.equal(chatRouter.currentRoute.value.name, 'secretary-agent-target')
assert.equal(routePermission(chatRouter.currentRoute.value), null)

await chatRouter.push('/agents/personal')
assert.equal(chatRouter.currentRoute.value.fullPath, '/agents/secretary')
assert.equal(chatRouter.currentRoute.value.name, 'team-agent-chat')
assert.equal(routePermission(chatRouter.currentRoute.value), null)

for (const role of employeeRoles) {
  auth.staff.role = role
  await chatRouter.push('/agents')
  await chatRouter.push('/agents/secretary/S2')
  assert.equal(chatRouter.currentRoute.value.fullPath, '/agents/secretary')
}

console.log('route permission dry test passed')
