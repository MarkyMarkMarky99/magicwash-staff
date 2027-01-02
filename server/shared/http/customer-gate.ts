import type { VercelRequest } from '@vercel/node'
import { authenticateCustomer, LINE_APP_CHANNEL } from '../auth/customer-auth.js'
import { ApiError } from './api-error.js'
import type { ApiHandlerRequest } from './api-handler.js'
import type { GatewayModuleRoutes } from './gateway.types.js'

const rules = {
  'GET me': 'any',
  'POST link-requests': 'line-unlinked',
  'POST slips': 'linked',
  'POST registration': 'line-unlinked',
  'GET appointments': 'linked',
  'POST appointments': 'linked',
  'POST move-appointment': 'linked',
  'POST cancel-appointment': 'linked',
  'GET orders': 'linked',
  'GET orders/:id': 'linked',
  'GET invoices': 'linked',
  'GET invoices/:id': 'linked',
} as const

export async function dispatchCustomer(req: VercelRequest, request: ApiHandlerRequest, segments: string[],
  load: () => Promise<GatewayModuleRoutes>, authenticate = authenticateCustomer) {
  const [, resource, id] = segments
  const path = request.method + ' ' + resource + (id === undefined ? '' : '/:id')
  if (segments.length > 3 || !Object.hasOwn(rules, path)) throw ApiError.notFound()
  const rule = rules[path as keyof typeof rules]
  const customer = await authenticate(req)
  if ((rule === 'linked' && !customer.customerId) || (rule === 'line-unlinked'
    && (customer.channel !== LINE_APP_CHANNEL || customer.customerId || (resource === 'registration' && !customer.canRegister)))) {
    throw ApiError.forbidden()
  }
  const routes = await load()
  const handler = id === undefined ? routes.namedItems?.[resource!] : routes.nestedItems?.[resource!]
  if (!handler) throw ApiError.notFound()
  const result = await handler.handleRequest({ ...request, customer })
  return { ...result, headers: { ...result.headers, 'Cache-Control': 'private, no-store' } }
}
