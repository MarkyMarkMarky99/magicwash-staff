import type { VercelRequest } from '@vercel/node'
import { authenticateCustomer, LINE_APP_CHANNEL } from '../auth/customer-auth.js'
import { ApiError } from './api-error.js'
import type { ApiHandlerRequest } from './api-handler.js'
import type { GatewayModuleRoutes } from './gateway.types.js'

const rules = {
  'GET me': { channel: LINE_APP_CHANNEL, state: 'any' },
  'POST link-requests': { channel: LINE_APP_CHANNEL, state: 'unlinked' },
  'POST slips': { channel: LINE_APP_CHANNEL, state: 'linked' },
  'POST registration': { channel: LINE_APP_CHANNEL, state: 'unlinked' },
  'GET appointments': { channel: LINE_APP_CHANNEL, state: 'linked' },
  'POST appointments': { channel: LINE_APP_CHANNEL, state: 'linked' },
  'GET orders': { channel: LINE_APP_CHANNEL, state: 'linked' },
  'GET orders/:id': { channel: LINE_APP_CHANNEL, state: 'linked' },
  'GET invoices': { channel: LINE_APP_CHANNEL, state: 'linked' },
  'GET invoices/:id': { channel: LINE_APP_CHANNEL, state: 'linked' },
} as const

export async function dispatchCustomer(req: VercelRequest, request: ApiHandlerRequest, segments: string[],
  load: () => Promise<GatewayModuleRoutes>, authenticate = authenticateCustomer) {
  const [, resource, id] = segments
  const path = request.method + ' ' + resource + (id === undefined ? '' : '/:id')
  if (segments.length > 3 || !Object.hasOwn(rules, path)) throw ApiError.notFound()
  const rule = rules[path as keyof typeof rules]
  const customer = await authenticate(req)
  if (customer.channel !== rule.channel) throw ApiError.forbidden()
  if ((rule.state === 'linked' && !customer.customerId) || (rule.state === 'unlinked' && (customer.customerId || (resource === 'registration' && !customer.canRegister)))) {
    throw ApiError.forbidden()
  }
  const routes = await load()
  const handler = id === undefined ? routes.namedItems?.[resource!] : routes.nestedItems?.[resource!]
  if (!handler) throw ApiError.notFound()
  const result = await handler.handleRequest({ ...request, customer })
  return { ...result, headers: { ...result.headers, 'Cache-Control': 'private, no-store' } }
}
