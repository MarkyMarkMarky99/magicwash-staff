import { telegramCallbackSchema } from '../../../contracts/customer-links/customer-links-api.schema.js'
import { findStaffById } from '../../shared/auth/staff-list.js'
import { ApiError } from '../../shared/http/api-error.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import { customerIdentities } from '../../shared/repositories/customer-identity.repository.js'
import { confirmationProof, customerLinkTelegram } from './customer-link-telegram.client.js'
import { canDecideLink, customerLinks, matchesSecret } from './customer-links.service.js'

const callbackData = /^cl:([pkrbPK]):([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})(?::([\w-]{16}))?$/

export class CustomerLinkWebhook {
  constructor(
    private readonly identities = customerIdentities,
    private readonly telegram = customerLinkTelegram,
    private readonly links = customerLinks,
    private readonly findStaff = findStaffById,
  ) {}

  async receive(secret: unknown, payload: unknown) {
    if (!matchesSecret(secret, process.env.TELEGRAM_WEBHOOK_SECRET)) throw ApiError.unauthorized()
    const { callback_query: query } = parseOrThrow(telegramCallbackSchema, payload)
    if (String(query.message.chat.id) !== process.env.CUSTOMER_APPROVAL_TELEGRAM_CHAT_ID?.trim()) throw ApiError.forbidden()
    const data = callbackData.exec(query.data)
    if (!data) throw ApiError.badRequest('Invalid link action')
    const action = data[1]!
    const requestId = data.slice(2, 7).join('-')
    const telegramId = String(query.from.id)
    const staffId = await this.identities.telegramStaffId(telegramId)
    const staff = staffId ? await this.findStaff(staffId, { includeBlankEmail: true }) : undefined
    if (!staffId) return this.respond(query.id, 'Ask an admin to register your Telegram ID ' + telegramId, true)
    if (!canDecideLink(staff, requestId, action === 'r' ? 'reject' : 'approve')) {
      return this.respond(query.id, 'You cannot decide customer link requests.', true)
    }
    const request = await this.identities.linkRequest(requestId)
    if (String(request.telegram_message_id) !== String(query.message.message_id)) throw ApiError.forbidden()
    if (request.status !== 'open') return this.respond(query.id, 'This request has already been decided.', true)
    if (action === 'b') {
      await this.telegram.restore(request)
      return this.respond(query.id, 'Approval cancelled.')
    }
    const customerId = request.telegram_customer_id
    if (action !== 'r' && !customerId) return this.respond(query.id, 'Choose a customer in the staff app.', true)
    const method = action.toLowerCase() === 'p' ? 'called_phone' : 'known_chat'
    if (action === 'p' || action === 'k') {
      await this.telegram.confirm(request, method, telegramId)
      return this.respond(query.id, 'Press Confirm approval to continue.')
    }
    if (action !== 'r' && !matchesSecret(data[7], confirmationProof(requestId, method, telegramId))) {
      return this.respond(query.id, 'Start approval with your own Telegram account.', true)
    }
    try {
      if (action === 'r') await this.links.decide(requestId, staff, 'reject')
      else await this.links.decide(requestId, staff, 'approve', { customerId, verificationMethod: method }, true)
    } catch (error) {
      if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
        return this.respond(query.id, 'Request changed. Check it in the staff app.', true)
      }
      throw error
    }
    return this.respond(query.id, action === 'r' ? 'Rejected.' : 'Approved.')
  }

  private async respond(callbackId: string, text: string, alert = false) {
    try {
      await this.telegram.answer(callbackId, text, alert)
    } catch {
      console.error('Customer link callback acknowledgement failed')
    }
    return { received: true as const }
  }
}

export const customerLinkWebhook = new CustomerLinkWebhook()
