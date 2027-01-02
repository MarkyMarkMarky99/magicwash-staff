import { importPKCS8, SignJWT } from 'jose'
import { z } from 'zod'
import { customerAuthApiContract, magicLinkExchangeResultSchema, magicLinkExchangeSchema } from '../../../contracts/customer-auth/customer-auth-api.schema.js'
import { LINE_APP_CHANNEL, MAGIC_LINK_CHANNEL } from '../../shared/auth/customer-auth.js'
import { ApiError } from '../../shared/http/api-error.js'
import { ApiHandler } from '../../shared/http/api-handler.js'
import { ok } from '../../shared/http/response.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import { customerIdentities, LINE_USER_ID } from '../../shared/repositories/customer-identity.repository.js'
import { readServiceAccountCredentials } from '../../shared/repositories/google-auth.js'
import { requireEnv } from '../../shared/utils/env.js'
import { hashMagicCode } from './customer-magic-links.js'

const verificationSchema = z.object({ client_id: z.string(), expires_in: z.number().positive() })
const profileSchema = z.object({ userId: z.string().regex(LINE_USER_ID) })

export async function verifyLineAccessToken(accessToken: string, request = fetch) {
  const channel = requireEnv('LINE_LOGIN_CHANNEL_ID').trim()
  if (!channel) throw new Error('LINE_LOGIN_CHANNEL_ID is blank')
  const signal = AbortSignal.timeout(5000)
  try {
    const url = new URL('https://api.line.me/oauth2/v2.1/verify')
    url.searchParams.set('access_token', accessToken)
    const verification = await request(url, { signal, redirect: 'error' })
    if (!verification.ok) throw ApiError.unauthorized()
    const token = verificationSchema.safeParse(await verification.json())
    if (!token.success || token.data.client_id !== channel) throw ApiError.unauthorized()
    const profile = await request('https://api.line.me/v2/profile', {
      headers: { Authorization: 'Bearer ' + accessToken }, signal, redirect: 'error',
    })
    if (!profile.ok) throw ApiError.unauthorized()
    const parsed = profileSchema.safeParse(await profile.json())
    if (!parsed.success) throw ApiError.unauthorized()
    return parsed.data.userId
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw ApiError.internal('LINE sign-in could not be verified')
  }
}

async function createCustomToken(identityId: string, bindingVersion?: string) {
  const { clientEmail, privateKey } = readServiceAccountCredentials()
  const now = Math.floor(Date.now() / 1000)
  const key = await importPKCS8(privateKey, 'RS256')
  return new SignJWT({
    uid: 'customer:' + identityId,
    claims: {
      customerChannel: bindingVersion ? MAGIC_LINK_CHANNEL : LINE_APP_CHANNEL,
      customerSignedInAt: now,
      ...(bindingVersion ? { customerBindingVersion: bindingVersion } : {}),
    },
  }).setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(clientEmail).setSubject(clientEmail)
    .setAudience('https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit')
    .setIssuedAt(now).setExpirationTime(now + 3600).sign(key)
}

export const customerAuthRoutes = {
  collection: new ApiHandler({}),
  namedItems: {
    'magic-link-exchange': new ApiHandler({
      POST: async ({ body, headers }) => {
        const input = magicLinkExchangeSchema.safeParse(body)
        if (!input.success || headers.authorization !== undefined || headers['x-api-key'] !== undefined) {
          throw ApiError.unauthorized('Magic link could not be used')
        }
        const customToken = await customerIdentities.exchangeMagicLink(hashMagicCode(input.data.code), createCustomToken)
        if (!customToken) throw ApiError.unauthorized('Magic link could not be used')
        return {
          ...ok(magicLinkExchangeResultSchema.parse({ customToken, linkState: 'linked' })),
          headers: { 'Cache-Control': 'private, no-store' },
        }
      },
    }),
    'line-exchange': new ApiHandler({
      POST: async ({ body }) => {
        const { accessToken } = parseOrThrow(customerAuthApiContract.request.create, body)
        const lineUserId = await verifyLineAccessToken(accessToken)
        const identity = await customerIdentities.signIn(lineUserId)
        const customToken = await createCustomToken(identity.id)
        return { ...ok({ customToken, linkState: identity.customerId ? 'linked' : 'unlinked' } as const),
          headers: { 'Cache-Control': 'private, no-store' } }
      },
    }),
  },
}
