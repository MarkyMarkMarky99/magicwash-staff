import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { VercelRequest } from '@vercel/node'
import { decodeJwt, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { authRoutes } from '../../../../server/modules/auth/auth.module.js'
import { authenticateStaff } from '../../../../server/shared/auth/staff-auth.js'
import { findStaffIdByKeyHash, hashStaffKey } from '../../../../server/shared/auth/staff-credentials.js'
import { verifyStaffSession } from '../../../../server/shared/auth/staff-session.js'
import { ApiGateway } from '../../../../server/shared/http/api-gateway.js'
import { SheetsApiClient, type SheetsApiValue } from '../../../../server/shared/repositories/sheets-api.client.js'

const secret = 'dry-test-staff-session-secret'
const project = 'staff-key-dry-test'
process.env.STAFF_SESSION_SECRET = secret
process.env.STAFF_SPREADSHEET_ID = 'staff-key-dry-test'
process.env.FIREBASE_PROJECT_ID = project

const staffHeader = ['Email', 'Name', 'Role', 'Active', 'StaffId', 'Phone', 'Address', 'Position', 'StartDate', 'Departments']
const staffRows = [
  ['member@example.test', 'Member', 'staff', true, 'member', '', '', '', '', 'Packaging'],
  ['admin@example.test', 'Admin', 'admin', true, 'admin'],
  ['', 'Key only', 'intake', true, 'no-email'],
  ['', 'Inactive', 'staff', false, 'inactive'],
]
const staffKey = (char: string) => `MWK-${char.repeat(42)}A`
const inactiveKey = staffKey('I')
const missingKey = staffKey('M')
const credentials: SheetsApiValue[][] = [
  ['StaffId', 'KeyHash', 'IssuedAt', 'IssuedBy'],
  ['inactive', hashStaffKey(inactiveKey), '', ''],
  ['missing', hashStaffKey(missingKey), '', ''],
]
let credentialReads = 0
let appends = 0
let updates = 0
SheetsApiClient.prototype.readRange = async (range, options) => {
  assert.equal(options?.valueRenderOption, 'UNFORMATTED_VALUE')
  if (range === 'A:D') {
    credentialReads += 1
    return credentials.map(row => [...row])
  }
  if (range === '1:1') return [staffHeader]
  if (range === 'A2:J') return staffRows
  assert.equal(range, 'A:J')
  return [staffHeader, ...staffRows]
}
SheetsApiClient.prototype.appendRows = async (rows, mode, width) => {
  assert.equal(mode, 'RAW')
  assert.equal(width, 4)
  appends += 1
  credentials.push(...rows.map(row => [...row]))
  return { updates: { updatedRows: rows.length, updatedData: { values: rows } } }
}
SheetsApiClient.prototype.updateCells = async (ranges, mode) => {
  assert.equal(mode, 'RAW')
  updates += 1
  for (const { range, values } of ranges) {
    const match = /^Credentials!A(\d+):D\1$/.exec(range)
    assert.ok(match)
    credentials[Number(match[1]) - 1] = [...values[0]!]
  }
  return { responses: [] }
}

const { privateKey, publicKey } = await generateKeyPair('RS256')
const jwk = { ...await exportJWK(publicKey), kid: 'staff-key-test', alg: 'RS256' }
globalThis.fetch = async (input) => {
  assert.equal(String(input), 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
  return Response.json({ keys: [jwk] })
}
async function google(email: string) {
  return new SignJWT({ email, email_verified: true })
    .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
    .setIssuer(`https://securetoken.google.com/${project}`).setAudience(project)
    .setSubject('firebase-staff').setIssuedAt().setExpirationTime('5m').sign(privateKey)
}

const gateway = new ApiGateway({
  auth: async () => authRoutes,
  staff: async () => (await import('../../../../server/modules/staff/staff.module.js')).staffRoutes,
}, authenticateStaff)
const call = (method: string, path: string, headers: VercelRequest['headers'] = {}, body?: unknown) =>
  gateway.handleRequest({ method, url: `/api/${path}`, headers, query: {}, body } as VercelRequest)
const data = <T>(result: Awaited<ReturnType<typeof call>>): T => {
  assert.equal(result.status, 200)
  return (result.body as { data: T }).data
}
const bearer = (token: string) => ({ authorization: `Bearer ${token}` })
const member = bearer(await google('member@example.test'))
const admin = bearer(await google('admin@example.test'))
const issue = (headers: VercelRequest['headers'], staffId?: string) =>
  call('POST', 'auth/staff-key', headers, staffId === undefined ? {} : { staffId })
const exchange = (key: string) => call('POST', 'auth/key-session', {}, { key })

assert.equal((await issue({})).status, 401)
assert.equal((await issue(member, 'no-email')).status, 403)
assert.equal((await issue(admin, 'missing')).status, 404)
const first = data<{ staffId: string; key: string }>(await issue(member))
assert.equal(first.staffId, 'member')
assert.match(first.key, /^MWK-[A-Za-z0-9_-]{43}$/)
assert.equal(Buffer.from(first.key.slice(4), 'base64url').length, 32)
const hash = createHash('sha256').update(first.key).digest('hex')
assert.equal(hashStaffKey(first.key), hash)
assert.deepEqual(credentials[3]?.slice(0, 2), ['member', hash])
assert.match(String(credentials[3]?.[2]), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
assert.equal(credentials[3]?.[3], 'member')
assert.equal(JSON.stringify(credentials).includes(first.key), false)
assert.equal(await findStaffIdByKeyHash(hash), 'member')
const reads = credentialReads
assert.equal(await findStaffIdByKeyHash(hash), 'member')
assert.equal(credentialReads, reads)
const originalNow = Date.now
try {
  Date.now = () => originalNow() + 60_001
  assert.equal(await findStaffIdByKeyHash(hash), 'member')
  assert.equal(credentialReads, reads + 1)
} finally {
  Date.now = originalNow
}

const apiKey = { 'x-api-key': first.key }
assert.deepEqual(data(await call('GET', 'auth/me', apiKey)), data(await call('GET', 'auth/me', member)))
assert.deepEqual((data(await call('GET', 'auth/me', member)) as { departments: string[] }).departments, ['Packaging'])
assert.equal((await call('GET', 'auth/me', { ...apiKey, ...member })).status, 401)
assert.equal((await call('GET', 'auth/me', { 'x-api-key': staffKey('U') })).status, 401)
assert.equal((await call('GET', 'auth/me', { 'x-api-key': inactiveKey })).status, 403)
assert.equal((await call('GET', 'auth/me', { 'x-api-key': missingKey })).status, 403)
assert.equal((await exchange(inactiveKey)).status, 403)
assert.equal((await exchange(missingKey)).status, 403)
assert.equal((await exchange(staffKey('U'))).status, 401)
assert.equal((await exchange('wrong')).status, 401)
assert.equal((await issue(apiKey)).status, 401)

const exchangeResult = await exchange(first.key)
assert.equal(exchangeResult.headers?.['Cache-Control'], 'no-store')
const { token, expiresAt } = data<{ token: string; expiresAt: string }>(exchangeResult)
const claims = decodeJwt(token)
assert.equal(claims.iss, 'magicwash-staff-key')
assert.equal(claims.sub, 'member')
assert.equal(claims.kh, hash.slice(0, 16))
assert.equal(Date.parse(expiresAt), claims.exp! * 1000)
assert.ok(Date.parse(expiresAt) - Date.now() >= 12 * 60 * 60 * 1000 - 1500)
assert.equal((await call('GET', 'auth/me', bearer(token))).status, 200)
assert.equal((await issue(bearer(token))).status, 401)

for (const [issuer, expiration] of [['magicwash-staff-key', '1s ago'], ['wrong-issuer', '5m']]) {
  const invalid = await new SignJWT({ kh: hash.slice(0, 16) }).setProtectedHeader({ alg: 'HS256' })
    .setIssuer(issuer).setSubject('member').setExpirationTime(expiration).sign(new TextEncoder().encode(secret))
  await assert.rejects(verifyStaffSession(invalid), { status: 401 })
  assert.equal((await call('GET', 'auth/me', bearer(invalid))).status, 401)
}

const rotated = data<{ staffId: string; key: string }>(await issue(member, 'MEMBER'))
assert.equal(rotated.staffId, 'member')
assert.notEqual(rotated.key, first.key)
assert.equal(appends, 1)
assert.equal(updates, 1)
assert.equal(credentials.filter(row => row[0] === 'member').length, 1)
assert.equal(await findStaffIdByKeyHash(hash), undefined)
assert.equal((await call('GET', 'auth/me', apiKey)).status, 401)
assert.equal((await call('GET', 'auth/me', bearer(token))).status, 401)
assert.equal((await exchange(rotated.key)).status, 200)

const other = data<{ staffId: string; key: string }>(await issue(admin, 'NO-EMAIL'))
assert.equal(other.staffId, 'no-email')
assert.equal(credentials.find(row => row[0] === 'no-email')?.[3], 'admin')
const otherSession = data<{ token: string }>(await exchange(other.key))
for (const headers of [{ 'x-api-key': other.key }, bearer(otherSession.token)]) {
  assert.deepEqual(data(await call('GET', 'auth/me', headers)),
    { staffId: 'no-email', email: '', name: 'Key only', role: 'intake', departments: [] })
  const profile = data<{ staffId: string; email: string }>(await call('GET', 'staff/me', headers))
  assert.equal(profile.staffId, 'no-email')
  assert.equal(profile.email, '')
}

const adminKeys = await Promise.all([issue(admin), issue(admin)])
const adminHashes = adminKeys.map(result => hashStaffKey(data<{ key: string }>(result).key))
const adminRows = credentials.filter(row => row[0] === 'admin')
assert.equal(adminRows.length, 1)
assert.ok(adminHashes.includes(String(adminRows[0]?.[1])))
for (const adminHash of adminHashes) {
  assert.equal(await findStaffIdByKeyHash(adminHash), adminHash === adminRows[0]?.[1] ? 'admin' : undefined)
}

delete process.env.STAFF_SESSION_SECRET
assert.equal((await exchange(other.key)).status, 500)
assert.equal((await call('GET', 'auth/me', bearer(otherSession.token))).status, 500)
assert.equal((await call('GET', 'auth/me', { 'x-api-key': other.key })).status, 200)
assert.equal((await call('GET', 'auth/me', member)).status, 200)

console.log('staff key dry test passed')
