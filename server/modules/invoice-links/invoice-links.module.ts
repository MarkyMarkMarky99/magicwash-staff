import { ApiHandler } from '../../shared/http/api-handler.js'
import { ok } from '../../shared/http/response.js'
import { invoiceLinks } from './invoice-links.service.js'

export const invoiceLinkRoutes = {
  collection: new ApiHandler({}),
  item: new ApiHandler({
    GET: async ({ params }) => ({
      ...ok(await invoiceLinks.view(params.id)),
      headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
    }),
  }),
}
