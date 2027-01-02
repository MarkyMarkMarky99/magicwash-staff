import { ApiError } from '../../shared/http/api-error.js'
import { ApiHandler, type ApiHandlerRequest } from '../../shared/http/api-handler.js'
import { ok } from '../../shared/http/response.js'
import { requireStaffId } from '../../shared/http/session-actor.js'
import { customerLinks } from './customer-links.service.js'
import { customerLinkWebhook } from './customer-link-webhook.js'
import { customerBotCards } from './customer-bot-cards.service.js'

export const customerLinkRequestRoutes = {
  collection: new ApiHandler({
    GET: async () => ({
      ...ok(await customerLinks.list()),
      headers: { 'Cache-Control': 'private, no-store' },
    }),
  }),
  namedItems: {
    'telegram-staff': new ApiHandler({
      POST: async ({ body, staff }) => ok(await customerLinks.registerTelegramStaff(body, staff)),
    }),
  },
  itemActions: {
    approve: { collection: new ApiHandler({
      POST: async ({ params, staff, body }) => ok(await customerLinks.decide(params.id, staff, 'approve', body)),
    }) },
    reject: { collection: new ApiHandler({
      POST: async ({ params, staff }) => ok(await customerLinks.decide(params.id, staff, 'reject')),
    }) },
  },
}

export const customerLinkedAccountActions = {
  'linked-accounts': {
    collection: new ApiHandler({
      GET: async ({ params }) => ({
        ...ok(await customerLinks.accounts(params.id)),
        headers: { 'Cache-Control': 'private, no-store' },
      }),
    }),
    item: new ApiHandler({
      DELETE: async req => ok(await customerLinks.unlink(req.params.id, req.params.actionId, requireStaffId(req))),
    }),
  },
}

function workerSecret(headers: ApiHandlerRequest['headers']) {
  if (headers.authorization !== undefined || headers['x-api-key'] !== undefined) throw ApiError.unauthorized()
  return headers['x-customer-bot-secret']
}

export function createCustomerBotRoutes(cards = customerBotCards) {
  return {
    collection: new ApiHandler({}),
    namedItems: {
      'link-requests': new ApiHandler({
        POST: async ({ headers, body }) => ok(await customerLinks.fromBot(workerSecret(headers), body)),
      }),
      'magic-links': new ApiHandler({
        POST: async ({ headers, body }) => ({
          ...ok(await customerLinks.magicLinkFromBot(workerSecret(headers), body)),
          headers: { 'Cache-Control': 'private, no-store' },
        }),
      }),
      'card-context': new ApiHandler({
        POST: async ({ headers, body }) => ({
          ...ok(await cards.context(workerSecret(headers), body)),
          headers: { 'Cache-Control': 'private, no-store' },
        }),
      }),
      registration: new ApiHandler({
        POST: async ({ headers, body }) => ok(await cards.register(workerSecret(headers), body)),
      }),
      appointments: new ApiHandler({
        POST: async ({ headers, body }) => ok(await cards.pickup(workerSecret(headers), body)),
      }),
      'move-appointment': new ApiHandler({
        POST: async ({ headers, body }) => ok(await cards.move(workerSecret(headers), body)),
      }),
      'cancel-appointment': new ApiHandler({
        POST: async ({ headers, body }) => ok(await cards.cancel(workerSecret(headers), body)),
      }),
    },
  }
}

export const customerBotRoutes = createCustomerBotRoutes()

export const customerLinkTelegramRoutes = {
  collection: new ApiHandler({
    POST: async ({ headers, body }) => {
      if (headers.authorization !== undefined || headers['x-api-key'] !== undefined) throw ApiError.unauthorized()
      return ok(await customerLinkWebhook.receive(headers['x-telegram-bot-api-secret-token'], body))
    },
  }),
}
