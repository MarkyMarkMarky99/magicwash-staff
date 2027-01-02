import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { customerResourceIdSchema } from '../../../contracts/customer-app/customer-app-api.schema.js'
import { ApiError } from '../../shared/http/api-error.js'
import { requireEnv } from '../../shared/utils/env.js'
import { customerReads, type CustomerReadService } from '../customer-app/customer-read.service.js'

const dateSchema = z.string().date()
const signedKey = /^v1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/

function invoiceLinkSettings() {
  const secret = requireEnv('INVOICE_LINK_SECRET')
  const cutoff = dateSchema.parse(requireEnv('INVOICE_LINK_LEGACY_CUTOFF'))
  if (Buffer.byteLength(secret.trim()) < 32) throw new Error('INVOICE_LINK_SECRET must contain at least 32 bytes')
  return { secret, cutoff }
}

function signature(number: string, secret: string) {
  return createHmac('sha256', secret).update('invoice-link:v1:').update(number).digest('base64url')
}

export class InvoiceLinksService {
  constructor(private readonly invoices: Pick<CustomerReadService, 'invoice'> = customerReads) {}

  async view(key: string | undefined) {
    const { secret, cutoff } = invoiceLinkSettings()
    if (typeof key !== 'string' || key.length > 300) throw ApiError.notFound()
    const match = signedKey.exec(key)
    if (match) {
      const number = Buffer.from(match[1]!, 'base64url').toString('utf8')
      if (Buffer.from(number).toString('base64url') !== match[1] || !customerResourceIdSchema.safeParse(number).success
        || !timingSafeEqual(Buffer.from(signature(number, secret)), Buffer.from(match[2]!))) throw ApiError.notFound()
      return this.invoices.invoice(number)
    }
    const number = customerResourceIdSchema.safeParse(key)
    if (key.startsWith('v1.') || !number.success || number.data !== key) throw ApiError.notFound()
    const invoice = await this.invoices.invoice(number.data)
    const issued = dateSchema.safeParse(invoice.issuedDate)
    if (!issued.success || issued.data >= cutoff) throw ApiError.notFound()
    return invoice
  }

  async link(number: string | undefined) {
    const { secret } = invoiceLinkSettings()
    const parsed = customerResourceIdSchema.safeParse(number)
    if (!parsed.success) throw ApiError.notFound()
    await this.invoices.invoice(parsed.data)
    const url = new URL(requireEnv('CUSTOMER_APP_URL'))
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid CUSTOMER_APP_URL')
    const encoded = Buffer.from(parsed.data).toString('base64url')
    url.searchParams.set('invoiceKey', 'v1.' + encoded + '.' + signature(parsed.data, secret))
    return { url: url.href }
  }
}

export const invoiceLinks = new InvoiceLinksService()
