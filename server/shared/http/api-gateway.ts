import { timingSafeEqual } from 'node:crypto'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { authenticateStaffIdentity, rejectMixedStaffCredentials, usesStaffKey, type StaffAuthenticator, type StaffIdentityAuthenticator } from '../auth/staff-auth.js'
import { findStaffById } from '../auth/staff-list.js'
import type { StaffMember } from '../auth/staff-list.js'
import { API_ERROR_CODES } from '../../../contracts/shared/api.schema.js'
import { ApiError } from './api-error.js'
import type { ApiHandlerRequest, ApiQueryParams } from './api-handler.js'
import { errorBody, type ApiResult, writeResult } from './response.js'
import { authorizeSecretary, resolveSecretary, secretaryOwnerId } from './secretary-policy.js'
import type { GatewayModuleRoutes, RouteLoader } from './gateway.types.js'

type RouteRegistry = Record<string, RouteLoader>

export class ApiGateway {
  constructor(
    private readonly registry: RouteRegistry,
    private readonly authenticate: StaffAuthenticator,
    private readonly authenticateIdentity: StaffIdentityAuthenticator = authenticateStaffIdentity,
  ) {}

  handleRequest = async (req: VercelRequest): Promise<ApiResult> => {
    try {
      return await this.dispatch(req)
    } catch (error) {
      return toErrorResult(error)
    }
  }

  handle = async (req: VercelRequest, res: VercelResponse): Promise<void> => {
    writeResult(res, await this.handleRequest(req))
  }

  private dispatch = async (req: VercelRequest): Promise<ApiResult> => {
    rejectMixedStaffCredentials(req.headers)
    const ownerId = secretaryOwnerId(req.headers)
    let segments: string[]
    try {
      segments = parsePath(req)
    } catch (error) {
      if (ownerId !== undefined) throw ApiError.forbidden()
      throw error
    }
    const secretaryStatus = segments[0] === 'staff' && segments.length === 3 && segments[2] === 'secretary-status'
    const hasAiServiceKey = hasAiRouteServiceKey(req, segments, secretaryStatus)
    if (secretaryStatus && !hasAiServiceKey) throw ApiError.forbidden()
    const secretary = ownerId === undefined ? undefined : await resolveSecretary(ownerId)
    if (secretary) authorizeSecretary(toApiRequest(req, segments, secretary), segments, secretary.onBehalfOf)
    if (segments.length === 0 || segments.length > 4) {
      throw ApiError.notFound('Route not found')
    }

    const moduleName = segments[0]
    if (!Object.prototype.hasOwnProperty.call(this.registry, moduleName)) {
      throw ApiError.notFound('Route not found')
    }

    const isAuthAction = moduleName === 'auth' && segments.length === 2 && req.method === 'POST'
    const isKeySession = isAuthAction && segments[1] === 'key-session'
    if (isAuthAction && segments[1] === 'staff-key' && usesStaffKey(req.headers)) throw ApiError.unauthorized()
    const loader = this.registry[moduleName]
    if (hasAiServiceKey && moduleName === 'laundry-items' && Object.keys(req.body ?? {}).some((field) => field !== 'itemId' && field !== 'updatedBy')) {
      throw ApiError.forbidden('AI service key may only update itemId (and optional updatedBy)')
    }
    if (hasAiServiceKey && moduleName === 'work-orders' && req.method === 'PATCH') {
      const changes = Object.keys(req.body ?? {}).filter((field) => field !== 'updatedBy')
      const completes = changes.length === 1 && req.body.status === 'COMPLETED'
      const changesDueDate = changes.length === 1 && changes[0] === 'dueDate'
      if (!completes && !changesDueDate) {
        throw ApiError.forbidden('AI service key may only set work order status to COMPLETED or change dueDate')
      }
    }
    const identity = moduleName === 'staff' && !hasAiServiceKey && !secretary ? await this.authenticateIdentity(req) : undefined
    let staff = secretary ?? identity?.staff
    if (hasAiServiceKey && !secretaryStatus) {
      staff = await findStaffById('AI')
      if (!staff) throw ApiError.forbidden('AI is not an active staff member')
    } else if (!secretary && moduleName !== 'staff' && !isKeySession && !isPublicModule(moduleName) && !hasInvoicePrintKey(req, segments)) {
      staff = await this.authenticate(req)
    }
    if (staff?.role === 'device' && moduleName !== 'auth' && moduleName !== 'staff') {
      const operatorId = req.headers['x-operator-id']
      if (operatorId !== undefined) {
        const operator = typeof operatorId === 'string' ? await findStaffById(operatorId) : undefined
        if (!operator) throw ApiError.forbidden('Operator is not an active staff member')
        staff = { ...operator, role: 'staff' }
      } else if (req.method !== 'GET') {
        throw ApiError.forbidden('Scan a staff card first')
      }
    }
    let routes: GatewayModuleRoutes
    try {
      routes = await loader()
    } catch (error) {
      console.error('Failed to initialize API module route', { moduleName, error })
      return internalErrorResult()
    }

    const actionName = segments[2]
    const actions = routes.itemActions
    const action = actionName && actions && Object.hasOwn(actions, actionName) ? actions[actionName] : undefined
    const namedItem = segments.length === 2 && routes.namedItems && Object.hasOwn(routes.namedItems, segments[1]!)
      ? routes.namedItems[segments[1]!] : undefined
    const handler = action
      ? segments.length === 4 ? action.item : action.collection
      : segments.length === 3 && routes.nestedItem?.path === segments[1] ? routes.nestedItem.handler
        : segments.length === 1 ? routes.collection : segments.length === 2 ? namedItem ?? routes.item : undefined
    if (!handler) {
      throw ApiError.notFound('Route not found')
    }

    const request = toApiRequest(req, segments, staff, identity?.email)
    if (action) request.params = { id: segments[1]!, ...(segments[3] ? { actionId: segments[3] } : {}) }
    return handler.handleRequest(request)
  }
}

function isPublicModule(moduleName: string): boolean {
  return moduleName === 'portal' || moduleName === 'delivery-tracking'
}

function hasInvoicePrintKey(req: VercelRequest, segments: string[]): boolean {
  if (segments[0] !== 'invoices' || segments.length !== 2 || req.method !== 'GET') return false
  const expectedKey = process.env.PRINT_API_KEY
  const suppliedKey = req.headers['x-print-api-key']
  if (!expectedKey?.trim() || typeof suppliedKey !== 'string') return false
  const expected = Buffer.from(expectedKey)
  const supplied = Buffer.from(suppliedKey)
  return expected.length === supplied.length && timingSafeEqual(expected, supplied)
}

function hasAiRouteServiceKey(req: VercelRequest, segments: string[], secretaryStatus: boolean): boolean {
  const [moduleName] = segments
  const allowed = (moduleName === 'laundry-items' && segments.length === 2 && req.method === 'PATCH')
    || (moduleName === 'appointments' && (
      (req.method === 'GET' && segments.length <= 2)
      || (req.method === 'POST' && segments.length === 1)
      || (req.method === 'PATCH' && segments.length === 2)
    ))
    || (moduleName === 'job-tickets' && (
      (req.method === 'GET' && (segments.length === 1 || (segments.length === 2 && segments[1] === 'department-work')))
      || (req.method === 'POST' && segments.length === 2 && ['complete-order', 'complete-orders', 'reopen'].includes(segments[1]!))
    ))
    || (moduleName === 'work-orders' && (
      (req.method === 'GET' && segments.length === 1)
      || (req.method === 'PATCH' && segments.length === 2)
    ))
    || (moduleName === 'work-transactions' && req.method === 'GET' && segments.length === 1)
    || (moduleName === 'staff' && req.method === 'GET' && segments.length === 2 && segments[1] === 'directory')
    || (secretaryStatus && req.method === 'GET')
    || (moduleName === 'customers' && req.method === 'GET' && segments.length <= 2)
  if (!allowed) return false
  const expectedKey = process.env.AI_SERVICE_KEY
  const suppliedKey = req.headers['x-service-key']
  if (!expectedKey?.trim() || typeof suppliedKey !== 'string') return false
  const expected = Buffer.from(expectedKey)
  const supplied = Buffer.from(suppliedKey)
  return expected.length === supplied.length && timingSafeEqual(expected, supplied)
}

function parsePath(req: VercelRequest): string[] {
  const pathname = getPathname(req.url)

  if (isPublicApiPath(pathname) && !isGatewayDestinationPath(pathname)) {
    return parseSegments(pathname.slice('/api/'.length), true)
  }

  const routePath = getRoutePath(req)
  if (routePath !== undefined) {
    return parseSegments(routePath.value, routePath.isRaw)
  }

  if (isGatewayDestinationPath(pathname)) {
    return []
  }

  throw ApiError.notFound('Route not found')
}

function getPathname(url: string | undefined): string {
  try {
    return new URL(url ?? '/', 'http://internal').pathname
  } catch {
    throw ApiError.badRequest('Malformed API path')
  }
}

function isPublicApiPath(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/')
}

function isGatewayDestinationPath(pathname: string): boolean {
  return pathname === '/api/[...path]' || pathname === '/api/[...path]/'
}

function getRoutePath(
  req: VercelRequest,
): { value: string | string[]; isRaw: boolean } | undefined {
  // Generic Vercel rewrites deliver the splat as a query parameter.
  // Keep the raw value from req.url so encoded slashes stay within one segment.
  const rawValue = getRawRoutePath(req.url)
  if (rawValue !== undefined) {
    return { value: rawValue, isRaw: true }
  }

  for (const [key, value] of Object.entries(req.query ?? {})) {
    if (isRoutePathQueryKey(key)) {
      return { value, isRaw: false }
    }
  }

  return undefined
}

function getRawRoutePath(url: string | undefined): string | string[] | undefined {
  if (!url) return undefined

  let search: string
  try {
    search = new URL(url, 'http://internal').search.slice(1)
  } catch {
    return undefined
  }

  const values: string[] = []
  for (const pair of search.split('&')) {
    const separator = pair.indexOf('=')
    const rawKey = separator === -1 ? pair : pair.slice(0, separator)
    let key: string
    try {
      key = decodeURIComponent(rawKey)
    } catch {
      continue
    }
    if (!isRoutePathQueryKey(key)) continue
    values.push(separator === -1 ? '' : pair.slice(separator + 1))
  }

  if (values.length === 0) return undefined
  return values.length === 1 ? values[0] : values
}

function isRoutePathQueryKey(key: string): boolean {
  const normalizedKey = key.toLowerCase()
  return normalizedKey === 'path' || normalizedKey === '...path'
}

function parseSegments(path: string | string[], decodeSegments: boolean): string[] {
  const rawSegments = Array.isArray(path) ? [...path] : path.split('/')
  if (rawSegments.length === 0) return []
  if (rawSegments.at(-1) === '') {
    rawSegments.pop()
  }
  if (rawSegments.some((segment) => segment === '')) {
    throw ApiError.badRequest('Malformed API path')
  }

  return rawSegments.map((segment) => {
    if (!decodeSegments) return segment
    try {
      return decodeURIComponent(segment)
    } catch {
      throw ApiError.badRequest('Malformed API path')
    }
  })
}

function toApiRequest(req: VercelRequest, segments: string[], staff?: StaffMember, email?: string): ApiHandlerRequest {
  const query = Object.fromEntries(
    Object.entries(req.query ?? {}).filter(([key]) => !isRoutePathQueryKey(key)),
  ) as ApiQueryParams

  return {
    method: req.method ?? 'GET',
    query,
    body: req.body,
    headers: req.headers,
    params: segments.length >= 2 ? { id: segments.at(-1)! } : {},
    staff,
    email,
  }
}

function toErrorResult(error: unknown): ApiResult {
  if (error instanceof ApiError) {
    return {
      status: error.status,
      body: errorBody(error.code, error.message, error.details),
    }
  }

  console.error('Unhandled API gateway error', error)
  return internalErrorResult()
}

function internalErrorResult(): ApiResult {
  return {
    status: 500,
    body: errorBody(API_ERROR_CODES.INTERNAL_ERROR, 'Internal server error'),
  }
}
