import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import type { z } from 'zod'
import { CustomerReadService } from '../../../../../server/modules/customer-app/customer-read.service.js'
import type { SourceRow } from '../../../../../server/modules/customer-app/customer-read.mapper.js'
import { InvoiceLinksService } from '../../../../../server/modules/invoice-links/invoice-links.service.js'
import { PaymentService } from '../../../../../server/modules/payments/payment.module.js'
import { PaymentSlipService } from '../../../../../server/modules/payments/payment-slip.service.js'
import { uploadPaymentSlip, verifyPaymentSlip } from '../../../../../server/modules/payments/payment-slip-client.js'
import type { paymentsRowSchema } from '../../../../../server/sheets/Payments/Payments.db-contract.js'

type Row = z.infer<typeof paymentsRowSchema>
const payments: Array<Partial<Row>> = []
const repository = {
  read: async () => payments,
  readFresh: async () => payments.map(row => ({
    ...row,
    amount: (row.amount ?? '') as Row['amount'],
  })),
  append: async (row: Partial<Row>) => {
    payments.push(row)
    return row as Row
  },
  update: async (id: string, patch: Partial<Row>) => {
    const row = payments.find(payment => payment.payment_id === id)!
    return Object.assign(row, patch) as Row
  },
}
const reader = (rows: SourceRow[]) => () => ({ read: async () => rows })
const reads = new CustomerReadService({
  orders: reader([]), orderItems: reader([]), photos: reader([]),
  invoices: reader([
    { invoice_number: 'INV-1', customer_id: 'one', status: 'ISSUED', issued_date: '2026-12-31' },
    { invoice_number: 'INV-2', customer_id: 'two', status: 'ISSUED', issued_date: '2027-01-02' },
  ]),
  invoiceItems: reader([
    { invoice_number: 'INV-1', net_total: 500 },
    { invoice_number: 'INV-2', net_total: 500 },
  ]),
  payments: reader(payments),
})
process.env.INVOICE_LINK_SECRET = 'synthetic-signed-link-secret-only-for-testing'
process.env.INVOICE_LINK_LEGACY_CUTOFF = '2027-01-02'
process.env.CUSTOMER_APP_URL = 'https://example.test'
process.env.SLIPOK_ENDPOINT_URL = 'https://api.slipok.com/api/line/apikey/test'
process.env.SLIPOK_API_KEY = 'synthetic-slipok'
const links = new InvoiceLinksService(reads)
const key = new URL((await links.link('INV-2')).url).searchParams.get('invoiceKey')!

let release = Promise.resolve()
const locked = <T>(work: () => Promise<T>): Promise<T> => {
  const result = release.then(work)
  release = result.then(() => undefined, () => undefined)
  return result
}
let uploaded = 0
let providerCalls = 0
let storageFails = false
let provider = () => Response.json({ success: true, data: { amount: 100, transRef: '00001', transTimestamp: '2027-01-01T02:00:00Z' } })
globalThis.fetch = async (url, options) => {
  assert.equal(String(url), process.env.SLIPOK_ENDPOINT_URL)
  assert.equal(new Headers(options?.headers).get('x-authorization'), 'synthetic-slipok')
  const body = JSON.parse(String(options?.body))
  assert.deepEqual(Object.keys(body), ['files', 'log'])
  assert.equal(body.log, true)
  providerCalls++
  return provider()
}
const service = new PaymentSlipService(() => repository, locked, async () => {
  uploaded++
  if (storageFails) throw new Error('Synthetic storage failure')
  return 'https://example.test/slip/' + uploaded
}, verifyPaymentSlip, reads.invoice.bind(reads), links.view.bind(links))
const photo = (tail: number) => ({
  proofFile: Buffer.from([0xff, 0xd8, 0xff, tail]).toString('base64'), proofFilename: 'slip.jpg', proofContentType: 'image/jpeg',
})
const first = photo(1)
await assert.rejects(service.forCustomer('two', { invoiceNumber: 'INV-1', ...first }), { status: 404 })
await assert.rejects(service.forLink('INV-2', first), { status: 404 })
await assert.rejects(service.forLink(key, { ...first, invoiceNumber: 'INV-1' }), { status: 422 })
await assert.rejects(service.forLink(key, { ...first, proofContentType: 'image/png' }), { status: 400 })
await assert.rejects(service.forLink(key, { ...first, proofFile: 'AAAA=' }), { status: 400 })
await assert.rejects(service.forLink(key, { ...first, proofFile: Buffer.alloc(1000001).toString('base64') }), { status: 400 })
assert.equal(uploaded, 0)

const [verified, retry] = await Promise.all([
  service.forCustomer('one', { invoiceNumber: 'INV-1', ...first }),
  service.forLink('INV-1', first),
])
assert.deepEqual(verified, retry)
assert.equal(verified.status, 'VERIFIED')
assert.equal(uploaded, 1)
assert.equal(providerCalls, 1)
assert.equal(payments[0]?.paid_at, '2027-01-01 09:00:00')
assert.equal((await reads.invoice('INV-1')).balanceDue, 400)

const sameImage = await service.forLink(key, first)
assert.equal(sameImage.status, 'PENDING')
assert.equal(sameImage.reasonCode, 'SLIP_DUPLICATE')
const sameTransfer = await service.forLink(key, photo(2))
assert.equal(sameTransfer.reasonCode, 'SLIP_DUPLICATE')
assert.equal((await reads.invoice('INV-2')).balanceDue, 500)

provider = () => Response.json({ code: 1014, data: { amount: 45, transRef: 'WRONG' } }, { status: 400 })
const pending = await service.forLink(key, photo(3))
assert.equal(pending.status, 'PENDING')
assert.equal(pending.reasonCode, 'SLIPOK_1014')
assert.equal(pending.amount, 45)
assert.equal((await reads.invoice('INV-2')).balanceDue, 500)
provider = () => new Response('not JSON', { status: 503 })
const unreadable = await service.forLink(key, photo(4))
assert.equal(unreadable.status, 'PENDING')
assert.equal(unreadable.amount, null)
assert.ok(payments.at(-1)?.proof_url)
assert.deepEqual(await service.forLink(key, photo(4)), unreadable)
provider = () => Response.json({ success: true, data: { amount: 500 } })
assert.equal((await service.forLink(key, photo(5))).status, 'PENDING')
storageFails = true
const before = { rows: payments.length, providerCalls }
await assert.rejects(service.forLink(key, photo(6)), /Synthetic storage/)
assert.deepEqual({ rows: payments.length, providerCalls }, before)

const staff = new PaymentService({ repository, locked })
for (const id of [sameImage.paymentId, sameTransfer.paymentId]) {
  await assert.rejects(staff.update(id, { action: 'VERIFY', amount: 100 }, 'billing'), { status: 409 })
}
payments.find(row => row.payment_id === unreadable.paymentId)!.paid_at = 46388.5 as unknown as string
const reviewed = await staff.update(unreadable.paymentId, { action: 'VERIFY', amount: 50 }, 'billing')
assert.equal(reviewed.paidAt, '2027-01-01 12:00:00')
assert.equal((await reads.invoice('INV-2')).balanceDue, 450)
assert.equal((await service.forLink(key, photo(4))).status, 'VERIFIED')

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
process.env.FIREBASE_STORAGE_BUCKET = 'synthetic.firebase.test'
process.env.FIREBASE_PROJECT_ID = 'synthetic'
process.env.GOOGLE_SERVICE_ACCOUNT_KEY = Buffer.from(JSON.stringify({
  client_email: 'synthetic@example.test',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
})).toString('base64')
const png = Buffer.from('89504e470d0a1a0a', 'hex')
let expectedBucket = 'synthetic.firebase.test'
let storageStatus = 200
let uploadedMetadata: { name: string; metadata: { firebaseStorageDownloadTokens: string } }
globalThis.fetch = async (url, options) => {
  if (String(url) === 'https://oauth2.googleapis.com/token') {
    const assertion = new URLSearchParams(String(options?.body)).get('assertion')!
    const claims = JSON.parse(Buffer.from(assertion.split('.')[1]!, 'base64url').toString())
    assert.equal(claims.scope, 'https://www.googleapis.com/auth/devstorage.read_write')
    return Response.json({ access_token: 'synthetic-storage-token', expires_in: 3600 })
  }
  assert.equal(String(url), 'https://storage.googleapis.com/upload/storage/v1/b/' + expectedBucket + '/o?uploadType=multipart')
  const headers = new Headers(options?.headers)
  assert.equal(headers.get('Authorization'), 'Bearer synthetic-storage-token')
  assert.match(headers.get('Content-Type')!, /^multipart\/related; boundary=/)
  const multipart = Buffer.from(options?.body as Uint8Array)
  const [, , metadata] = multipart.toString().split('\r\n')
  assert.equal(metadata, '')
  uploadedMetadata = JSON.parse(multipart.toString().split('\r\n')[3]!)
  assert.ok(multipart.includes(png))
  return new Response(null, { status: storageStatus })
}
const proofUrl = new URL(await uploadPaymentSlip(png, 'image/png'))
assert.equal(proofUrl.host, 'firebasestorage.googleapis.com')
assert.equal(decodeURIComponent(proofUrl.pathname.split('/').at(-1)!), uploadedMetadata!.name)
assert.equal(proofUrl.searchParams.get('token'), uploadedMetadata!.metadata.firebaseStorageDownloadTokens)
delete process.env.FIREBASE_STORAGE_BUCKET
expectedBucket = 'synthetic.firebasestorage.app'
assert.match(await uploadPaymentSlip(png, 'image/png'), /synthetic[.]firebasestorage[.]app/)
storageStatus = 403
const errors: unknown[][] = []
const report = console.error
try {
  console.error = (...details) => { errors.push(details) }
  await assert.rejects(uploadPaymentSlip(png, 'image/png'), /Slip upload failed/)
} finally {
  console.error = report
}
assert.deepEqual(errors, [['Slip upload failed', { provider: 'Google Cloud Storage', status: 403 }]])
console.log('Slip authorization, validation, pending records, payment deduplication and review passed')
