import { z } from 'zod'
import { customerInvoicesApi } from '../customer-app/customer-read-api.schema.js'
import type { ModuleApiContract } from '../shared/module-api-contract.js'

export const invoiceLinkSchema = z.object({ url: z.string().url() })

export const invoiceLinksApiContract = {
  query: { list: z.never() },
  response: { list: customerInvoicesApi.response.list, detail: customerInvoicesApi.response.list },
} satisfies ModuleApiContract
