import { customerMeSchema } from '../../../../contracts/customer-app/customer-app-api.schema.js'
import assert from 'node:assert/strict'
import type { VercelRequest } from '@vercel/node'
import { exportJWK, exportPKCS8, generateKeyPair, jwtVerify, SignJWT } from 'jose'
import { routeRegistry } from '../../../../server/api/route-registry.js'
import { authenticateStaff } from '../../../../server/shared/auth/staff-auth.js'
import { customerIdentities, type CustomerIdentity } from '../../../../server/shared/repositories/customer-identity.repository.js'
import { ApiGateway } from '../../../../server/shared/http/api-gateway.js'
import { CustomerReadService, customerReads } from '../../../../server/modules/customer-app/customer-read.service.js'
import { customerBooking } from '../../../../server/modules/customer-app/customer-booking.js'
import { customerService } from '../../../../server/modules/customers/customer.module.js'
import type { SourceRow } from '../../../../server/modules/customer-app/customer-read.mapper.js'

const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true })
const jwk = { ...await exportJWK(publicKey), kid: 'synthetic', alg: 'RS256' }
const project = 'synthetic'
process.env.FIREBASE_PROJECT_ID = project
process.env.LINE_LOGIN_CHANNEL_ID = 'our-channel'
process.env.CUSTOMERS_STORE = 'supabase'
process.env.GOOGLE_SERVICE_ACCOUNT_KEY = Buffer.from(JSON.stringify({
  client_email: 'synthetic@example.test', private_key: await exportPKCS8(privateKey),
})).toString('base64')

const reader = (rows: SourceRow[]) => () => ({ read: async () => rows })
const service = new CustomerReadService({
  orders: reader([{ id: 'owned', customer_id: 'customer-one', quantity: 1 }, { id: 'foreign', customer_id: 'other', quantity: 1 }]),
  orderItems: reader([]), photos: reader([]),
  invoices: reader([{ invoice_number: 'owned', customer_id: 'customer-one', status: 'ISSUED' },
    { invoice_number: 'foreign', customer_id: 'other', status: 'ISSUED' }]),
  invoiceItems: reader([]), payments: reader([]),
})
customerReads.orders = service.orders.bind(service)
customerReads.order = service.order.bind(service)
customerReads.invoices = service.invoices.bind(service)
customerReads.invoice = service.invoice.bind(service)
customerBooking.list = async id => {
  assert.equal(id, 'customer-one')
  return []
}
customerService.getById = async id => {
  assert.equal(id, 'customer-one')
  return { customerId: id, customerIndex: 'CUS', customerName: 'Synthetic', phone: null, address: null,
    location: null, customerType: 'Member', priceGroup: null, registeredDate: 'Date(2027,0,1)', facebook: null,
    lineId: null, whatsapp: null, email: null }
}

const lineId = 'U' + 'a'.repeat(32)
const identityId = '12345678-1234-1234-1234-123456789012'
let identity: CustomerIdentity | null = { id: identityId, lineUserId: lineId, customerId: null, canRegister: true }
let resolutions = 0
customerIdentities.resolve = async (id) => {
  assert.equal(id, identityId)
  resolutions++
  return identity
}
let signIns = 0
customerIdentities.signIn = async (id) => {
  assert.equal(id, lineId)
  signIns++
  return identity!
}

let profileReads = 0
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input))
  if (url.hostname === 'www.googleapis.com') return Response.json({ keys: [jwk] })
  assert.equal(url.hostname, 'api.line.me')
  if (url.pathname === '/oauth2/v2.1/verify') {
    const token = url.searchParams.get('access_token')
    return Response.json({ client_id: token === 'wrong' ? 'other-channel' : 'our-channel', expires_in: token === 'expired' ? 0 : 60 })
  }
  assert.equal(url.pathname, '/v2/profile')
  assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer valid')
  profileReads++
  return Response.json({ userId: lineId })
}

const gateway = new ApiGateway(routeRegistry, authenticateStaff)
const call = (path: string, options: Partial<VercelRequest> = {}) =>
  gateway.handleRequest({ url: '/api' + path, headers: {}, method: 'GET', query: {}, ...options } as VercelRequest)
const exchange = (accessToken: string) => call('/customer-auth/line-exchange', {
  method: 'POST', body: { accessToken },
})
assert.equal((await exchange('wrong')).status, 401)
assert.equal((await exchange('expired')).status, 401)
assert.equal(profileReads, 0)
assert.equal(signIns, 0)
const exchangeResult = await exchange('valid')
assert.equal(exchangeResult.status, 200)
const exchangeBody = exchangeResult.body as { data: { customToken: string; linkState: string } }
assert.equal(exchangeBody.data.linkState, 'unlinked')
assert.equal(profileReads, 1)
assert.equal(signIns, 1)
const { payload } = await jwtVerify(exchangeBody.data.customToken, publicKey, {
  issuer: 'synthetic@example.test',
  audience: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
})
assert.equal(payload.uid, 'customer:' + identityId)
assert.equal((payload.claims as { customerChannel: string }).customerChannel, 'line-app')

const current = Math.floor(Date.now() / 1000)
async function bearer(provider: string, subject: string, signedInAt: number = current, channel = 'line-app', expires = '5m', version?: string) {
  const token = await new SignJWT({
    firebase: { sign_in_provider: provider }, customerChannel: channel, customerSignedInAt: signedInAt,
    email: 'staff@example.test', email_verified: true, customerBindingVersion: version,
  }).setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
    .setIssuer('https://securetoken.google.com/' + project).setAudience(project)
    .setSubject(subject).setIssuedAt().setExpirationTime(expires).sign(privateKey)
  return { headers: { authorization: 'Bearer ' + token } }
}

const uid = 'customer:' + identityId
const bindingVersion = '12345678-4321-4321-4321-123456789012'
const staff = await bearer('google.com', 'staff')
const customer = await bearer('custom', uid)
const linkedGoogle = await bearer('google.com', uid)
assert.equal((await call('/customer-app/me', staff)).status, 401)
assert.equal((await call('/customer-app/me', linkedGoogle)).status, 401)
assert.equal((await call('/customer-app/me', { headers: { 'x-api-key': 'synthetic' } })).status, 401)
for (const credentials of [customer, linkedGoogle]) {
  for (const [path, method] of [['/customers', 'GET'], ['/auth/me', 'GET'], ['/staff', 'GET'], ['/staff', 'POST'], ['/auth/staff-key', 'POST'],
    ['/customer-link-requests', 'GET'], ['/customers/owned/linked-accounts', 'GET']]) {
    assert.equal((await call(path!, { ...credentials, method })).status, 401)
  }
}
for (const expired of [
  await bearer('custom', uid, current - 12 * 3600),
  await bearer('custom', uid, current + 120),
  await bearer('custom', uid, current, 'unknown'),
  await bearer('custom', uid, current, 'line-app', '-5m'),
]) assert.equal((await call('/customer-app/me', expired)).status, 401)

assert.equal(resolutions, 0)
async function me() {
  const response = await call('/customer-app/me', customer)
  assert.equal(response.status, 200)
  return customerMeSchema.parse((response.body as { data: unknown }).data)
}
assert.deepEqual(await me(), { linkState: 'unlinked', canRegister: true, profile: null })
assert.equal((await call('/customer-app/registration', { ...customer, method: 'POST', body: {} })).status, 422)
assert.equal((await call('/customer-app/orders', customer)).status, 403)
assert.equal((await call('/customer-app/appointments', customer)).status, 403)
for (const action of ['move-appointment', 'cancel-appointment']) {
  assert.equal((await call('/customer-app/' + action, { ...customer, method: 'POST' })).status, 403)
  assert.equal((await call('/customer-bot/' + action, { ...customer, method: 'POST' })).status, 401)
}
assert.equal((await call('/customer-app/invoices/owned', customer)).status, 403)
identity = { ...identity!, canRegister: false }
assert.deepEqual(await me(), { linkState: 'unlinked', canRegister: false, profile: null })
assert.equal((await call('/customer-app/link-requests', { ...customer, method: 'POST', body: {} })).status, 422)
assert.equal((await call('/customer-app/slips', { ...customer, method: 'POST' })).status, 403)
assert.equal((await call('/customer-bot/link-requests', { ...customer, method: 'POST' })).status, 401)
assert.equal((await call('/customer-link-telegram', { ...staff, method: 'POST' })).status, 401)
assert.equal((await call('/customer-app/registration', {
  ...customer, method: 'POST',
  body: { customerName: 'Synthetic Customer', phone: '0876543210', address: 'Synthetic Address', email: 'test@example.test' },
})).status, 403)
identity = { ...identity!, customerId: 'customer-one' }
const linked = await me()
assert.equal(linked.linkState, 'linked')
assert.equal(linked.canRegister, false)
assert.equal(linked.profile?.registeredDate, '2027-01-01')
assert.equal(linked.profile?.customerType, 'Member')
assert.equal((await call('/customer-app/orders/owned', customer)).status, 200)
assert.equal((await call('/customer-app/invoices/owned', customer)).status, 200)
assert.equal((await call('/customer-app/appointments', customer)).status, 200)
for (const action of ['move-appointment', 'cancel-appointment']) {
  assert.equal((await call('/customer-app/' + action, { ...staff, method: 'POST' })).status, 401)
  assert.equal((await call('/customer-app/' + action, { ...customer, method: 'POST', body: {} })).status, 422)
}
assert.equal((await call('/customer-app/orders/foreign', customer)).status, 404)
assert.equal((await call('/customer-app/link-requests', { ...customer, method: 'POST' })).status, 403)
assert.equal((await call('/customer-app/slips', { ...staff, method: 'POST' })).status, 401)
assert.equal((await call('/customer-app/slips', { ...customer, method: 'POST', body: {
  invoiceNumber: 'foreign', proofFile: 'AAAA', proofFilename: 'slip.jpg', proofContentType: 'image/jpeg',
} })).status, 404)
assert.equal((await call('/customer-app/invoices/foreign', customer)).status, 404)
assert.equal((await call('/customer-app/appointments/foreign', customer)).status, 404)
assert.equal((await call('/customer-app/registration', { ...customer, method: 'POST' })).status, 403)
let linkedMagic = true
customerIdentities.resolveMagicLink = async (id, version) =>
  linkedMagic && id === identityId && version === bindingVersion
    ? { id, customerId: 'customer-one', canRegister: false, bindingVersion }
    : null
const magic = await bearer('custom', uid, current - 13 * 3600, 'magic-link', '5m', bindingVersion)
for (const path of ['/customer-app/me', '/customer-app/appointments', '/customer-app/orders/owned', '/customer-app/invoices/owned']) {
  assert.equal((await call(path, magic)).status, 200)
}
for (const path of ['/customer-app/registration', '/customer-app/link-requests']) {
  assert.equal((await call(path, { ...magic, method: 'POST' })).status, 403)
}
assert.equal((await call('/customer-app/slips', { ...magic, method: 'POST', body: {
  invoiceNumber: 'foreign', proofFile: 'AAAA', proofFilename: 'slip.jpg', proofContentType: 'image/jpeg',
} })).status, 404)
assert.equal((await call('/customer-app/invoices/foreign', magic)).status, 404)
assert.equal((await call('/customers', magic)).status, 401)
for (const invalid of [
  await bearer('custom', uid, current - 24 * 3600, 'magic-link', '5m', bindingVersion),
  await bearer('custom', uid, current, 'magic-link'),
  await bearer('custom', uid, current, 'magic-link', '5m', identityId),
  await bearer('google.com', uid, current, 'magic-link', '5m', bindingVersion),
]) {
  assert.equal((await call('/customer-app/me', invalid)).status, 401)
}
assert.equal((await call('/customer-bot/magic-links', { ...magic, method: 'POST' })).status, 401)
assert.equal((await call('/customer-auth/magic-link-exchange', { ...staff, method: 'POST' })).status, 401)
assert.equal((await call('/customer-auth/magic-link-exchange')).status, 405)
linkedMagic = false
assert.equal((await call('/customer-app/me', magic)).status, 401)
identity = null
assert.equal((await call('/customer-app/orders/owned', customer)).status, 401)
assert.equal((await call('/portal/orders')).status, 404)
assert.ok(resolutions > 10)
console.log('Firebase, LINE exchange, magic-link sessions, customer gateway and ownership passed')
