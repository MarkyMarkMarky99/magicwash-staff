import { createHmac } from 'node:crypto'
import { z } from 'zod'
import type { LinkRequest, LinkVerification } from '../../shared/repositories/customer-identity.repository.js'
import { requireEnv } from '../../shared/utils/env.js'

type Button = { text: string; url: string } | { text: string; callback_data: string }

const actions: Record<LinkVerification, 'p' | 'k'> = { called_phone: 'p', known_chat: 'k' }

export function confirmationProof(id: string, method: LinkVerification, telegramId: string) {
  return createHmac('sha256', requireEnv('TELEGRAM_WEBHOOK_SECRET'))
    .update('customer-link-confirm:' + id + ':' + method + ':' + telegramId).digest('base64url').slice(0, 16)
}

function callback(request: LinkRequest, action: string) {
  return 'cl:' + action + ':' + request.id.replaceAll('-', '')
}

function mainButtons(request: LinkRequest, soleMatch: boolean): Button[][] {
  const url = new URL(requireEnv('CUSTOMER_APPROVAL_STAFF_URL'))
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid staff URL')
  url.searchParams.set('linkRequest', request.id)
  return [
    ...(soleMatch ? [[
      { text: 'Called, approve', callback_data: callback(request, 'p') },
      { text: 'Known from chat, approve', callback_data: callback(request, 'k') },
    ]] : []),
    [{ text: 'Open in staff app', url: url.href }, { text: 'Reject', callback_data: callback(request, 'r') }],
  ]
}

export class CustomerLinkTelegram {
  constructor(private readonly fetcher: typeof fetch = (...args) => fetch(...args)) {}

  async notice(request: LinkRequest, matches: readonly { customerCode: string }[]) {
    const codes = matches.map(match => match.customerCode).join(', ').slice(0, 2500)
    const result = await this.call('sendMessage', {
      chat_id: requireEnv('CUSTOMER_APPROVAL_TELEGRAM_CHAT_ID'),
      text: ['Customer link request', request.platform === 'line' ? 'LINE' : 'Messenger',
        request.name ?? '', 'Phone ending ' + request.phone.slice(-4), 'Customer codes ' + (codes || '—')]
        .filter(Boolean).join('\n'),
      reply_markup: { inline_keyboard: mainButtons(request, matches.length === 1) },
    })
    return z.object({ message_id: z.number().int().positive().safe() }).parse(result).message_id
  }

  async confirm(request: LinkRequest, method: LinkVerification, telegramId: string) {
    await this.editButtons(request, [[
      { text: 'Confirm approval', callback_data: callback(request, actions[method].toUpperCase()) + ':' +
        confirmationProof(request.id, method, telegramId) },
      { text: 'Back', callback_data: callback(request, 'b') },
    ]])
  }

  async restore(request: LinkRequest) {
    await this.editButtons(request, mainButtons(request, Boolean(request.telegram_customer_id)))
  }

  async answer(id: string, text: string, alert = false) {
    await this.call('answerCallbackQuery', { callback_query_id: id, text, show_alert: alert })
  }

  async close(request: LinkRequest, staffName: string) {
    if (request.telegram_message_id === null) return
    await this.call('editMessageText', {
      chat_id: requireEnv('CUSTOMER_APPROVAL_TELEGRAM_CHAT_ID'),
      message_id: Number(request.telegram_message_id),
      text: 'Customer link request ' + request.status + '\n' + staffName + '\n' + request.decided_at?.toISOString(),
      reply_markup: { inline_keyboard: [] },
    })
  }

  async notifyCustomer(request: LinkRequest) {
    const text = 'เชื่อมบัญชีเรียบร้อยแล้วค่ะ ตอนนี้คุณสามารถเข้าใช้งานแอป MagicWash ได้แล้ว'
    if (request.platform === 'line') {
      await this.post('https://api.line.me/v2/bot/message/push', {
        to: request.platform_user_id, messages: [{ type: 'text', text }],
      }, requireEnv('LINE_MESSAGING_ACCESS_TOKEN'))
      return
    }
    await this.post('https://graph.facebook.com/' + encodeURIComponent(request.account_key) + '/messages', {
      recipient: { id: request.platform_user_id }, message: { text }, messaging_type: 'RESPONSE',
    }, requireEnv('CUSTOMER_MESSENGER_PAGE_ACCESS_TOKEN'))
  }

  private async editButtons(request: LinkRequest, buttons: Button[][]) {
    await this.call('editMessageReplyMarkup', {
      chat_id: requireEnv('CUSTOMER_APPROVAL_TELEGRAM_CHAT_ID'),
      message_id: Number(request.telegram_message_id),
      reply_markup: { inline_keyboard: buttons },
    })
  }

  private async call(method: string, body: object) {
    const token = requireEnv('CUSTOMER_APPROVAL_TELEGRAM_BOT_TOKEN')
    const response = await this.post('https://api.telegram.org/bot' + token + '/' + method, body)
    return z.object({ ok: z.literal(true), result: z.unknown() }).parse(await response.json()).result
  }

  private async post(url: string, body: object, bearer?: string) {
    const response = await this.fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}) },
      body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) throw new Error('Customer link notification failed')
    return response
  }
}

export const customerLinkTelegram = new CustomerLinkTelegram()
