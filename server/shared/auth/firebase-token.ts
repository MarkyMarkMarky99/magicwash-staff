import type { VercelRequest } from '@vercel/node'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { ApiError } from '../http/api-error.js'
import { requireEnv } from '../utils/env.js'

const jwks = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))

export function bearerToken(headers: VercelRequest['headers']): string | undefined {
  const value = headers.authorization
  return typeof value === 'string' ? /^Bearer (\S+)$/.exec(value)?.[1] : undefined
}

export async function verifyFirebaseIdToken(headers: VercelRequest['headers']) {
  const project = requireEnv('FIREBASE_PROJECT_ID').trim()
  const token = bearerToken(headers)
  if (!token) throw ApiError.unauthorized()
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: 'https://securetoken.google.com/' + project,
      audience: project,
      algorithms: ['RS256'],
      requiredClaims: ['sub', 'exp', 'iat'],
    })
    if (!payload.sub) throw ApiError.unauthorized()
    return payload
  } catch {
    throw ApiError.unauthorized()
  }
}
