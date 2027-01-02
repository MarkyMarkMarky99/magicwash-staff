import type { VercelRequest } from '@vercel/node'
import { ApiError } from '../http/api-error.js'
import { customerIdentities } from '../repositories/customer-identity.repository.js'
import { verifyFirebaseIdToken } from './firebase-token.js'
import { usesStaffKey } from './staff-auth.js'

const LINE_SESSION_SECONDS = 12 * 60 * 60
export const LINE_APP_CHANNEL = 'line-app'

export async function authenticateCustomer(req: VercelRequest, verify = verifyFirebaseIdToken,
  resolve = customerIdentities.resolve.bind(customerIdentities), now = Date.now) {
  if (usesStaffKey(req.headers)) throw ApiError.unauthorized()
  const claims = await verify(req.headers)
  const id = /^customer:([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.exec(claims.sub ?? '')?.[1]
  const firebase = claims.firebase as { sign_in_provider?: unknown } | undefined
  const signedInAt = claims.customerSignedInAt
  const current = Math.floor(now() / 1000)
  if (!id || firebase?.sign_in_provider !== 'custom' || claims.customerChannel !== LINE_APP_CHANNEL
    || typeof signedInAt !== 'number' || !Number.isSafeInteger(signedInAt)
    || signedInAt > current || current - signedInAt >= LINE_SESSION_SECONDS) throw ApiError.unauthorized()
  const identity = await resolve(id)
  if (!identity) throw ApiError.unauthorized()
  return { ...identity, channel: LINE_APP_CHANNEL }
}
