import type { VercelRequest } from '@vercel/node'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { ApiError } from '../http/api-error.js'
import { findStaffById, getStaffList, type StaffMember } from './staff-list.js'
import { staffKeySchema } from '../../../contracts/auth/auth-api.schema.js'
import { findStaffIdByKeyHash, findStaffKeyHash, hashStaffKey } from './staff-credentials.js'
import { isStaffSessionToken, verifyStaffSession } from './staff-session.js'

const jwks = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))

export type StaffAuthenticator = (req: VercelRequest) => Promise<StaffMember>

export interface StaffIdentity {
  email: string
  staff?: StaffMember
}

export type StaffIdentityAuthenticator = (req: VercelRequest) => Promise<StaffIdentity>

function bearerToken(headers: VercelRequest['headers']): string | undefined {
  const value = headers.authorization
  return typeof value === 'string' ? /^Bearer (\S+)$/.exec(value)?.[1] : undefined
}

export function usesStaffKey(headers: VercelRequest['headers']): boolean {
  const token = bearerToken(headers)
  return headers['x-api-key'] !== undefined || (token !== undefined && isStaffSessionToken(token))
}

export function rejectMixedStaffCredentials(headers: VercelRequest['headers']): void {
  if (headers['x-api-key'] !== undefined && headers.authorization !== undefined) throw ApiError.unauthorized()
}

export async function verifyStaffToken(req: VercelRequest): Promise<string> {
  const projectId = process.env.FIREBASE_PROJECT_ID
  if (!projectId?.trim()) throw new Error('FIREBASE_PROJECT_ID is not set')
  const token = bearerToken(req.headers)
  if (!token) throw ApiError.unauthorized()

  let email: string
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ['RS256'],
    })
    if (typeof payload.email !== 'string' || !payload.email.trim() || payload.email_verified !== true) {
      throw ApiError.unauthorized()
    }
    email = payload.email.trim().toLowerCase()
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw ApiError.unauthorized()
  }

  return email
}

async function requireActiveStaff(staffId: string): Promise<StaffMember> {
  const staff = await findStaffById(staffId, { includeBlankEmail: true })
  if (!staff) throw ApiError.forbidden()
  return staff
}

export async function authenticateStaffKey(key: unknown): Promise<{ staff: StaffMember; keyHash: string }> {
  const parsed = staffKeySchema.safeParse(key)
  if (!parsed.success) throw ApiError.unauthorized()
  const keyHash = hashStaffKey(parsed.data)
  const staffId = await findStaffIdByKeyHash(keyHash)
  if (!staffId) throw ApiError.unauthorized()
  return { staff: await requireActiveStaff(staffId), keyHash }
}

export const authenticateStaffIdentity: StaffIdentityAuthenticator = async (req) => {
  rejectMixedStaffCredentials(req.headers)
  const key = req.headers['x-api-key']
  if (key !== undefined) {
    const { staff } = await authenticateStaffKey(key)
    return { email: staff.email.trim().toLowerCase(), staff }
  }
  const token = bearerToken(req.headers)
  if (token && isStaffSessionToken(token)) {
    const { staffId, kh } = await verifyStaffSession(token)
    const keyHash = await findStaffKeyHash(staffId)
    if (keyHash?.slice(0, 16) !== kh) throw ApiError.unauthorized()
    const staff = await requireActiveStaff(staffId)
    return { email: staff.email.trim().toLowerCase(), staff }
  }
  const email = await verifyStaffToken(req)
  return { email, staff: (await getStaffList()).get(email) }
}

export const authenticateStaff: StaffAuthenticator = async (req) => {
  const { staff } = await authenticateStaffIdentity(req)
  if (!staff) throw ApiError.forbidden()
  return staff
}
