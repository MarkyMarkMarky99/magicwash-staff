import { decodeJwt, jwtVerify, SignJWT } from 'jose'
import { ApiError } from '../http/api-error.js'
import { requireEnv } from '../utils/env.js'

const ISSUER = 'magicwash-staff-key'
const SESSION_SECONDS = 12 * 60 * 60

function sessionSecret(): Uint8Array {
  const secret = requireEnv('STAFF_SESSION_SECRET')
  if (!secret.trim()) throw new Error('STAFF_SESSION_SECRET is blank')
  return new TextEncoder().encode(secret)
}

export function isStaffSessionToken(token: string): boolean {
  try {
    return decodeJwt(token).iss === ISSUER
  } catch {
    return false
  }
}

export async function createStaffSession(staffId: string, keyHash: string) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS
  const token = await new SignJWT({ kh: keyHash.slice(0, 16) })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setSubject(staffId)
    .setExpirationTime(exp)
    .sign(sessionSecret())
  return { token, expiresAt: new Date(exp * 1000).toISOString() }
}

export async function verifyStaffSession(token: string): Promise<{ staffId: string; kh: string }> {
  const secret = sessionSecret()
  try {
    const { payload } = await jwtVerify(token, secret, {
      issuer: ISSUER, algorithms: ['HS256'], requiredClaims: ['sub', 'exp', 'kh'],
    })
    if (!payload.sub || typeof payload.kh !== 'string' || !/^[0-9a-f]{16}$/.test(payload.kh)) {
      throw ApiError.unauthorized()
    }
    return { staffId: payload.sub, kh: payload.kh }
  } catch {
    throw ApiError.unauthorized()
  }
}
