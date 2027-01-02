import permissionExport from './permissions-v4-v16.json' with { type: 'json' }

const routeMappings: Readonly<Record<string, readonly string[]>> = {
  'GET /invoices/:id': ['GET /invoices/:id', 'GET /invoices/:id/link'],
  'DELETE /order-intakes/:id/garments/:garmentId': ['DELETE /order-intakes/:orderId/garments/:photoId'],
  'POST /order-intakes/garments': ['POST /order-intakes/:orderId/garments'],
  'POST /order-intakes/approve': ['POST /order-intakes/:orderId/approve'],
  'POST /order-intakes/cancel': ['POST /order-intakes/:orderId/cancel'],
  'POST /bag-tag-prints': [],
  'GET /stock-takes/:id': ['GET /stock-takes/report'],
  'POST /stock-takes/:id (preview/finish/close/apply/cancel)': [
    'POST /stock-takes/preview',
    'POST /stock-takes/finish',
    'POST /stock-takes/close',
    'POST /stock-takes/apply',
    'POST /stock-takes/cancel',
    'POST /stock-takes/resolutions',
  ],
  'GET /staff/:id/secretary': [],
  'PATCH /staff/:id/secretary': [],
}

function roleValue(roleId: string): string {
  return roleId === 'customerService' ? 'customer_service' : roleId
}

export const employeeRolesForTable: readonly string[] = permissionExport.roles.map(({ id }) => roleValue(id))

export const permissionRows = [
  ...permissionExport.grants.flatMap(({ route, roles }) =>
    (routeMappings[route] ?? [route]).map((concreteRoute) => {
      const [method, path] = concreteRoute.split(' ')
      return { method, path, roles: roles.map(roleValue) }
    }),
  ),
  // The export grants no employee role access to stock-take scanning.
  { method: 'POST', path: '/stock-takes/scans', roles: [] },
  { method: 'PATCH', path: '/appointments/route-order', roles: ['customer_service', 'delivery'] },
  { method: 'POST', path: '/appointments/sheet-sync', roles: ['customer_service', 'delivery'] },
  { method: 'POST', path: '/customers/sheet-sync', roles: ['customer_service', 'delivery'] },
  { method: 'GET', path: '/contracts', roles: employeeRolesForTable },
  { method: 'GET', path: '/customer-link-requests', roles: ['customer_service'] },
  { method: 'POST', path: '/customer-link-requests/:id/approve', roles: ['customer_service'] },
  { method: 'POST', path: '/customer-link-requests/:id/reject', roles: ['customer_service'] },
  { method: 'GET', path: '/customers/:id/linked-accounts', roles: ['customer_service'] },
  { method: 'DELETE', path: '/customers/:id/linked-accounts/:identityId', roles: ['customer_service'] },
  { method: 'POST', path: '/customer-link-requests/telegram-staff', roles: [] },
  { method: 'GET', path: '/active-orders', roles: ['intake', 'customer_service', 'delivery', 'billing'] },
]

const matchers = permissionRows.map(({ method, path, roles }) => {
  const segments = path.slice(1).split('/')
  const specificity = segments.filter(segment => !segment.startsWith(':')).length
  return { method, roles, segments, specificity }
}).sort((left, right) => right.specificity - left.specificity)

export function can(role: string | null | undefined, method: string, path: string): boolean {
  if (role === 'admin') return true
  if (!role || !employeeRolesForTable.includes(role) || !path.startsWith('/')) return false

  const segments = path.split('?', 1)[0].replace(/^\/api(?=\/|$)/, '').replace(/\/$/, '').slice(1).split('/')
  const verb = method.toUpperCase()
  const row = matchers.find(candidate => candidate.method === verb && candidate.segments.length === segments.length
    && candidate.segments.every((segment, index) => segment === segments[index]
      || (segment.startsWith(':') && segments[index] !== '')))
  return row?.roles.includes(role) ?? false
}
