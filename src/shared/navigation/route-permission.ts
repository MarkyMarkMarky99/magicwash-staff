import type { RouteLocationRaw, RouteMeta, RouteParams } from 'vue-router'
import { jobTicketDepartmentSchema } from '@contracts/job-tickets/job-ticket-api.schema'
import type { CanCheck } from '@/shared/can-check'

/** The API call a page needs, checked against the shared permission table. */
export interface RoutePermission {
  method: string
  /** API path without `/api`; `:name` segments are filled from the route params when present. */
  path: string
}

declare module 'vue-router' {
  interface RouteMeta {
    permission?: RoutePermission
    departmentScoped?: true
  }
}

interface RouteLike {
  meta: RouteMeta
  params: RouteParams
}

export function routePermission(route: RouteLike): RoutePermission | null {
  const permission = route.meta.permission
  if (!permission) return null
  const path = permission.path.replace(/:([A-Za-z]+)/g, (segment, name: string) => {
    const value = route.params[name]
    const text = Array.isArray(value) ? value[0] : value
    return text ? encodeURIComponent(text) : segment
  })
  return { method: permission.method, path }
}

export interface StaffRouteScope {
  role: string
  departments: readonly string[]
}

export function routeAllowed(can: CanCheck, route: RouteLike, staff: StaffRouteScope | null): boolean {
  if (route.meta.departmentScoped && staff?.role !== 'admin'
    && !staff?.departments.some((department) => department.toLowerCase() === route.params.department)) return false
  const permission = routePermission(route)
  return permission === null || can(permission.method, permission.path)
}

/**
 * Where a denied or direct-link visit lands: the first page below the role can use.
 * `agent-list` has no permission, so a signed-in account always has somewhere to go.
 */
export const LANDING_LOCATIONS: readonly RouteLocationRaw[] = [
  { name: 'appointment-schedule' },
  { name: 'order-list' },
  ...jobTicketDepartmentSchema.options.filter(department => department !== 'Tagging').map(department => ({
    name: 'department-work', params: { department: department.toLowerCase() },
  })),
  { name: 'attendance' },
  { name: 'agent-list' },
]

export function landingFor(
  can: CanCheck,
  resolve: (location: RouteLocationRaw) => RouteLike,
  staff: StaffRouteScope | null,
): RouteLocationRaw {
  return LANDING_LOCATIONS.find((location) => routeAllowed(can, resolve(location), staff)) ?? { name: 'agent-list' }
}

/** The router guard's decision for a signed-in visit: `true` to enter, or where to send the role instead. */
export function routeAccess(
  can: CanCheck,
  to: RouteLike,
  resolve: (location: RouteLocationRaw) => RouteLike,
  staff: StaffRouteScope | null,
): true | RouteLocationRaw {
  return routeAllowed(can, to, staff) ? true : landingFor(can, resolve, staff)
}
