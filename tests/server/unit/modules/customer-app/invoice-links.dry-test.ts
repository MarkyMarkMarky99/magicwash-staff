import assert from 'node:assert/strict'
import { CustomerReadService } from '../../../../../server/modules/customer-app/customer-read.service.js'
import { InvoiceLinksService } from '../../../../../server/modules/invoice-links/invoice-links.service.js'
import type { SourceRow } from '../../../../../server/modules/customer-app/customer-read.mapper.js'

const reader = (rows: SourceRow[]) => () => ({ read: async () => rows })
const invoices = new CustomerReadService({
  orders: reader([]), orderItems: reader([]), photos: reader([]), invoiceItems: reader([]), payments: reader([]),
  invoices: reader([
    { invoice_number: 'before', issued_date: '2027-01-01', status: 'ISSUED' },
    { invoice_number: 'on', issued_date: '2027-01-02', status: 'ISSUED' },
    { invoice_number: 'after', issued_date: '2027-01-03', status: 'ISSUED' },
    { invoice_number: 'draft', issued_date: '2027-01-01', status: ' draft ' },
    { invoice_number: 'deleted', issued_date: '2027-01-01', status: 'ISSUED', deleted_at: '2027-01-02' },
    { invoice_number: 'unknown-date', issued_date: 'invalid', status: 'ISSUED' },
  ]),
})
const service = new InvoiceLinksService(invoices)
delete process.env.INVOICE_LINK_SECRET
await assert.rejects(service.view('before'), /INVOICE_LINK_SECRET/)
process.env.INVOICE_LINK_SECRET = 'synthetic-invoice-key-never-used-live'
process.env.INVOICE_LINK_LEGACY_CUTOFF = '2027-01-02'
process.env.CUSTOMER_APP_URL = 'https://customer.example.test/'
assert.equal((await service.view('before')).invoiceNumber, 'before')
for (const number of ['on', 'after', 'draft', 'deleted', 'unknown-date']) {
  await assert.rejects(service.view(number), { status: 404 })
}
await assert.rejects(service.link('draft'), { status: 404 })
const { url } = await service.link('after')
const key = new URL(url).searchParams.get('invoiceKey')!
assert.equal((await service.view(key)).invoiceNumber, 'after')
assert.deepEqual(await service.link('after'), { url })
await assert.rejects(service.view(key.slice(0, -1) + (key.endsWith('A') ? 'B' : 'A')), { status: 404 })
await assert.rejects(service.view(key.replace(Buffer.from('after').toString('base64url'), Buffer.from('before').toString('base64url'))), { status: 404 })
delete process.env.INVOICE_LINK_LEGACY_CUTOFF
await assert.rejects(service.view(key), /INVOICE_LINK_LEGACY_CUTOFF/)
console.log('Legacy cutoff, public invoice visibility, and signed invoice links passed')
