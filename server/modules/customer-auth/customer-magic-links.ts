import { createHash, randomBytes } from 'node:crypto'
import { magicLinkIssueResultSchema } from '../../../contracts/customer-auth/customer-auth-api.schema.js'
import { customerIdentities, type LinkAccount } from '../../shared/repositories/customer-identity.repository.js'
import { requireEnv } from '../../shared/utils/env.js'

export function hashMagicCode(code: string) {
  return createHash('sha256').update(code).digest('hex')
}

export async function issueMagicLink(account: LinkAccount, identities = customerIdentities) {
  const code = randomBytes(32).toString('base64url')
  if (!await identities.createMagicLink(account, hashMagicCode(code))) {
    return magicLinkIssueResultSchema.parse({ linkState: 'unlinked', url: null })
  }
  const base = requireEnv('CUSTOMER_APP_URL')
  if (!URL.canParse(base)) throw new Error('Invalid CUSTOMER_APP_URL')
  const url = new URL(base)
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid CUSTOMER_APP_URL')
  url.hash = 'magicCode=' + code
  return magicLinkIssueResultSchema.parse({ linkState: 'linked', url: url.href })
}
