import { magicLinkIssueSchema } from '../../../contracts/customer-auth/customer-auth-api.schema.js'
import { issueMagicLink } from '../customer-auth/customer-magic-links.js'
import { timingSafeEqual } from 'node:crypto'
import { bangkokToday, normalizeSheetDate } from '../../../shared/utils/bangkok-datetime.js'
import {
  approveLinkSchema, botLinkRequestSchema, linkAcknowledgement, linkDecisionSchema, linkedAccountSchema,
  linkRequestIdSchema, linkRequestListSchema, linkRequestSchema, registerTelegramStaffSchema,
} from '../../../contracts/customer-links/customer-links-api.schema.js'
import { customerResourceIdSchema } from '../../../contracts/customer-app/customer-app-api.schema.js'
import { can } from '../../../shared/permissions/permission-table.js'
import { findStaffById, type StaffMember } from '../../shared/auth/staff-list.js'
import { ApiError } from '../../shared/http/api-error.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import {
  customerIdentities, LINE_ACCOUNT_KEY, LINE_USER_ID, MESSENGER_ACCOUNT_KEY,
  type CustomerIdentity, type LinkAccount, type LinkRequest,
} from '../../shared/repositories/customer-identity.repository.js'
import { customerReadSources } from '../customer-app/customer-read.source.js'
import { customerLinkTelegram } from './customer-link-telegram.client.js'

export function matchesSecret(supplied: unknown, secret: string | undefined) {
  if (typeof supplied !== 'string' || !secret?.trim()) return false
  const value = Buffer.from(supplied)
  const expected = Buffer.from(secret)
  return value.length === expected.length && timingSafeEqual(value, expected)
}

export function botAccountScope(secret: unknown, lineOnly = false) {
  const line = matchesSecret(secret, process.env.CUSTOMER_BOT_SECRET_LINE)
  const messenger = matchesSecret(secret, process.env.CUSTOMER_BOT_SECRET_MESSENGER)
  if (line === messenger || (lineOnly && !line)) throw ApiError.unauthorized()
  return (userId: string): LinkAccount => {
    if (!(line ? LINE_USER_ID : /^[0-9]{1,32}$/).test(userId)) throw ApiError.validation('Invalid room user ID')
    return line ? { platform: 'line', accountKey: LINE_ACCOUNT_KEY, userId }
      : { platform: 'facebook_messenger', accountKey: MESSENGER_ACCOUNT_KEY, userId }
  }
}

export function canDecideLink(staff: StaffMember | undefined, id: string, action: 'approve' | 'reject') {
  return Boolean(staff?.staffId && can(staff.role, 'POST', '/customer-link-requests/' + id + '/' + action))
}

export class CustomerLinksService {
  constructor(
    private readonly identities = customerIdentities,
    private readonly telegram = customerLinkTelegram,
    private readonly orders = () => customerReadSources.orders().read(),
    private readonly findStaff = findStaffById,
  ) {}

  async fromApp(identity: CustomerIdentity, payload: unknown) {
    if (identity.customerId) throw ApiError.forbidden()
    const data = parseOrThrow(linkRequestSchema, payload)
    return this.request({ platform: 'line', accountKey: LINE_ACCOUNT_KEY, userId: identity.lineUserId },
      data.phone, data.name ?? null, identity.id)
  }

  async fromBot(secret: unknown, payload: unknown) {
    const account = botAccountScope(secret)
    const { phone, name, userId } = parseOrThrow(botLinkRequestSchema, payload)
    return this.request(account(userId), phone, name ?? null)
  }

  async magicLinkFromBot(secret: unknown, payload: unknown) {
    const account = botAccountScope(secret)
    const { userId } = parseOrThrow(magicLinkIssueSchema, payload)
    return issueMagicLink(account(userId), this.identities)
  }

  async fromDuplicateRegistration(identity: CustomerIdentity, phone: string, name: string) {
    return this.request({ platform: 'line', accountKey: LINE_ACCOUNT_KEY, userId: identity.lineUserId },
      phone, name, identity.id, true)
  }

  async list() {
    const requests = await this.identities.openLinkRequests()
    if (!requests.length) return []
    const matches = await this.identities.linkMatches([...new Set(requests.map(request => request.phone))], true)
    const ids = new Set(matches.map(match => match.customerId))
    const [accounts, orders] = ids.size
      ? await Promise.all([this.identities.linkedAccounts([...ids]), this.orders()])
      : [[], []]
    const lastOrders = new Map<string, string>()
    for (const order of orders) {
      const id = String(order.customer_id ?? '').trim()
      const date = order.received_date instanceof Date ? bangkokToday(order.received_date) : normalizeSheetDate(order.received_date)
      if (ids.has(id) && date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date > (lastOrders.get(id) ?? '')) lastOrders.set(id, date)
    }
    return linkRequestListSchema.parse(requests.map(request => ({
      id: request.id, platform: request.platform, name: request.name, phone: request.phone,
      createdAt: request.created_at.toISOString(), prospectHasProfile: request.prospect_profile !== null,
      matches: matches.filter(match => match.phone === request.phone).map(match => ({
        ...match, lastOrderDate: lastOrders.get(match.customerId) ?? null,
        profileConflict: match.profile !== null && request.prospect_profile !== null
          ? { customerProfile: match.profile, prospectProfile: request.prospect_profile } : null,
        accounts: accounts.filter(account => account.customerId === match.customerId),
      })),
    })))
  }

  async accounts(rawCustomerId: unknown) {
    const id = parseOrThrow(customerResourceIdSchema, rawCustomerId)
    return linkedAccountSchema.array().parse(await this.identities.linkedAccounts([id]))
  }

  async unlink(rawCustomerId: unknown, rawIdentityId: unknown, staffId: string) {
    await this.identities.unlink(parseOrThrow(customerResourceIdSchema, rawCustomerId),
      parseOrThrow(linkRequestIdSchema, rawIdentityId), staffId)
    return { unlinked: true as const }
  }

  async decide(rawId: unknown, staff: StaffMember | undefined, action: 'approve' | 'reject', payload?: unknown, requireSoleMatch = false) {
    const id = parseOrThrow(linkRequestIdSchema, rawId)
    if (!canDecideLink(staff, id, action)) throw ApiError.forbidden()
    const approval = action === 'approve' ? parseOrThrow(approveLinkSchema, payload) : undefined
    const current = await this.identities.linkRequest(id)
    const decided = await this.identities.decideLink(current, staff!.staffId, approval && { ...approval, requireSoleMatch })
    await Promise.all([
      this.bestEffort('decision', () => this.closeNotice(decided, staff!.name || staff!.staffId)),
      ...(approval ? [this.bestEffort('customer', () => this.telegram.notifyCustomer(decided))] : []),
    ])
    return linkDecisionSchema.parse({
      id, status: decided.status, customerId: decided.customer_id,
      decidedAt: decided.decided_at?.toISOString(), decidedBy: decided.decided_by,
    })
  }

  async registerTelegramStaff(payload: unknown, staff: StaffMember | undefined) {
    if (!staff?.staffId || !can(staff.role, 'POST', '/customer-link-requests/telegram-staff')) throw ApiError.forbidden()
    const input = parseOrThrow(registerTelegramStaffSchema, payload)
    const member = await this.findStaff(input.staffId, { includeBlankEmail: true })
    if (!canDecideLink(member, 'request', 'approve')) throw ApiError.validation('StaffId must belong to an active approver')
    await this.identities.registerTelegramStaff(input.telegramUserId, member!.staffId, staff.staffId)
    return { telegramUserId: input.telegramUserId, staffId: member!.staffId }
  }

  private async request(account: LinkAccount, phone: string, name: string | null, identityId?: string, fromRegistration = false) {
    const request = await this.identities.openLinkRequest(account, phone, name, identityId, fromRegistration)
    if (request) await this.bestEffort('request', async () => {
      const matches = await this.identities.linkMatches([request.phone])
      const messageId = await this.telegram.notice(request, matches)
      const stored = await this.identities.saveLinkNotice(request.id, messageId, matches.length === 1 ? matches[0]!.customerId : null)
      if (stored.status !== 'open') await this.closeNotice(stored, stored.decided_by!)
    })
    return linkAcknowledgement
  }

  private async closeNotice(request: LinkRequest, staffName: string) {
    if (request.telegram_message_id === null) return
    const code = request.customer_id ? await this.identities.customerCode(request.customer_id) : null
    await this.telegram.close(request, staffName, code)
  }

  private async bestEffort(kind: string, send: () => Promise<void>) {
    try {
      await send()
    } catch {
      console.error('Customer link notice failed', { kind })
    }
  }
}

export const customerLinks = new CustomerLinksService()
