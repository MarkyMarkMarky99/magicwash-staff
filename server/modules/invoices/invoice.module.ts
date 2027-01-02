import { invoiceLinks } from '../invoice-links/invoice-links.service.js'
import type { CreateInvoiceResponse } from '../../../contracts/invoices/invoice-api.schema.js'
import { requireStaffId } from '../../shared/http/session-actor.js'
import { ApiHandler } from '../../shared/http/api-handler.js'
import type { GatewayModuleRoutes } from '../../shared/http/gateway.types.js'
import { created, ok, paginatedBody, type ApiResult } from '../../shared/http/response.js'
import { InvoiceService } from './invoice.service.js'

/**
 * HTTP translation only — business rules live in `InvoiceService`.
 *
 * Hand-rolled routes — not `createCrudRoutes()` — because POST writes
 * multiple sheets through a non-standard six-outcome union the generic
 * factory can't express, and GET returns the shared paginated envelope with a real total.
 *
 * The POST response body IS the `CreateInvoiceResponse` discriminated union
 * from `contracts/invoices/invoice-api.schema.ts`, returned directly — not
 * wrapped in the generic `{ success, data, meta }` envelope `ok`/`okPaged`
 * build. GET, in contrast, DOES use the generic envelope, same as every
 * other read endpoint in the app.
 */

export const invoiceService = new InvoiceService()

function statusForResponse(response: CreateInvoiceResponse): number {
  switch (response.kind) {
    case 'created':
      return 201
    case 'validation_error':
      return 422
    case 'items_write_failed':
      // Nothing was written — the Sheets API rejected the whole item batch. Still a
      // failed request, but a safe one to retry as-is.
      return 502
    case 'invoice_write_failed':
      // Items ARE written; only the header row failed. A server-side
      // inconsistency that needs a person to reconcile, not a plain upstream
      // failure — distinct status from items_write_failed on purpose.
      return 500
    case 'order_link_failed':
      // Items AND the invoice header are both written; only the OrderForm
      // linkage failed. Also a server-side inconsistency needing a person to
      // reconcile — 500, like invoice_write_failed — but a DIFFERENT kind on
      // purpose: the client must never treat this as retryable, and folding
      // it into invoice_write_failed would risk exactly that.
      return 500
    case 'invoice_view_sync_failed':
      // The source invoice and order link are complete; only the materialized
      // read view failed to refresh.
      return 502
  }
}

export const invoiceRoutes: GatewayModuleRoutes = {
  collection: new ApiHandler({
    GET: async (req) => {
      const { items, pagination } = await invoiceService.list(req.query)
      return { status: 200, body: paginatedBody(items, pagination) }
    },
    POST: async (req): Promise<ApiResult<CreateInvoiceResponse>> => {
      const response = await invoiceService.create(req.body, requireStaffId(req))
      return { status: statusForResponse(response), body: response }
    },
  }),
  itemActions: {
    link: {
      collection: new ApiHandler({
        GET: async ({ params }) => ({
          ...ok(await invoiceLinks.link(params.id)),
          headers: { 'Cache-Control': 'private, no-store' },
        }),
      }),
    },
  },
  item: new ApiHandler({
    GET: async (req) => ok(await invoiceService.getById(req.params.id)),
    PATCH: async (req) => ok(await invoiceService.update(req.params.id, req.body, requireStaffId(req))),
  }),
}

export const invoiceItemRoutes: GatewayModuleRoutes = {
  collection: new ApiHandler({
    GET: async (req) => {
      const { items, pagination } = await invoiceService.listItems(req.query)
      return { status: 200, body: paginatedBody(items, pagination) }
    },
  }),
}

export const invoiceDraftRoutes: GatewayModuleRoutes = {
  collection: new ApiHandler({
    POST: async (req) => created(await invoiceService.createDraft(req.body, requireStaffId(req))),
  }),
  item: new ApiHandler({
    PUT: async (req) => ok(await invoiceService.updateDraft(req.params.id, req.body, requireStaffId(req))),
    DELETE: async (req) => ok(await invoiceService.deleteDraft(req.params.id, requireStaffId(req))),
  }),
  itemActions: {
    approve: {
      collection: new ApiHandler({
        POST: async (req) => ok(await invoiceService.approveDraft(req.params.id, requireStaffId(req))),
      }),
    },
  },
}
