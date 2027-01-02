import assert from 'node:assert/strict'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import type { VercelRequest } from '@vercel/node'
import { ApiGateway } from '../../../../server/shared/http/api-gateway.js'
import { authRoutes } from '../../../../server/modules/auth/auth.module.js'
import { authenticateStaff } from '../../../../server/shared/auth/staff-auth.js'
import { invalidateStaffListCache } from '../../../../server/shared/auth/staff-list.js'
import { SheetsApiClient } from '../../../../server/shared/repositories/sheets-api.client.js'

const staff = { staffId: 'staff-id', email: 'Admin@Example.com', name: 'Admin', role: 'admin' as const, departments: ['Packaging'] as const }
const gateway = new ApiGateway({ auth: async () => authRoutes }, async () => staff)
const request = (method: string, path: string) => ({ method, url: path, query: {}, headers: {} }) as VercelRequest
const result = await gateway.handleRequest(request('GET', '/api/auth/me'))
assert.equal(result.status, 200)
assert.deepEqual((result.body as { data: unknown }).data, staff)
assert.equal(await gateway.handleRequest(request('GET', '/api/auth/other')).then((value) => value.status), 404)
assert.equal((await gateway.handleRequest(request('GET', '/api/auth/card'))).status, 404)
const wrongMethod = await gateway.handleRequest(request('POST', '/api/auth/me'))
assert.equal(wrongMethod.status, 405)
assert.equal(wrongMethod.headers?.Allow, 'GET')

const projectId = 'auth-me-dry-test'
const previousProjectId = process.env.FIREBASE_PROJECT_ID
const previousSpreadsheetId = process.env.STAFF_SPREADSHEET_ID
const originalReadRange = SheetsApiClient.prototype.readRange
const originalFetch = globalThis.fetch
const { privateKey, publicKey } = await generateKeyPair('RS256')
const jwk = { ...await exportJWK(publicKey), kid: 'test-key', alg: 'RS256' }
const rows = [
  ['worker@example.com', 'Worker', 'staff', true, 'worker-id'],
  ['intake@example.com', 'Intake', 'intake', true, 'intake-id'],
] as const
const signInGateway = new ApiGateway({ auth: async () => authRoutes }, authenticateStaff)
try {
  process.env.FIREBASE_PROJECT_ID = projectId
  process.env.STAFF_SPREADSHEET_ID = 'staff-dry-test'
  invalidateStaffListCache()
  globalThis.fetch = async (input) => {
    assert.equal(String(input), 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
    return Response.json({ keys: [jwk] })
  }
  SheetsApiClient.prototype.readRange = async (range) => {
    assert.equal(range, 'A:J')
    return [['Email', 'Name', 'Role', 'Active', 'StaffId', 'Phone', 'Address', 'Position', 'StartDate', 'Departments'],
      ...rows.map(row => [...row, '', '', '', '', 'Logistics, Washing'])]
  }
  for (const [email, name, role, , staffId] of rows) {
    const token = await new SignJWT({ email, email_verified: true })
      .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
      .setIssuer(`https://securetoken.google.com/${projectId}`)
      .setAudience(projectId)
      .setSubject('firebase-staff').setIssuedAt().setExpirationTime('5m')
      .sign(privateKey)
    const req = request('GET', '/api/auth/me')
    req.headers.authorization = `Bearer ${token}`
    const signedIn = await signInGateway.handleRequest(req)
    assert.equal(signedIn.status, 200, role)
    assert.deepEqual((signedIn.body as { data: unknown }).data, { staffId, email, name, role, departments: ['Washing', 'Logistics'] })
  }
} finally {
  globalThis.fetch = originalFetch
  SheetsApiClient.prototype.readRange = originalReadRange
  invalidateStaffListCache()
  if (previousProjectId === undefined) delete process.env.FIREBASE_PROJECT_ID
  else process.env.FIREBASE_PROJECT_ID = previousProjectId
  if (previousSpreadsheetId === undefined) delete process.env.STAFF_SPREADSHEET_ID
  else process.env.STAFF_SPREADSHEET_ID = previousSpreadsheetId
}

console.log('auth me dry test passed')
