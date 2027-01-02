import { paymentSlips } from '../payments/payment-slip.service.js'
import { ApiHandler } from '../../shared/http/api-handler.js'
import { ok } from '../../shared/http/response.js'
import { invoiceLinks } from './invoice-links.service.js'

export const invoiceLinkRoutes = {
  collection: new ApiHandler({}),
  itemActions: {
    slip: { collection: new ApiHandler({
      POST: async ({ params, body }) => ({
        ...ok(await paymentSlips.forLink(params.id, body)),
        headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
      }),
    }) },
  },
  item: new ApiHandler({
    GET: async ({ params }) => ({
      ...ok(await invoiceLinks.view(params.id)),
      headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
    }),
  }),
}
