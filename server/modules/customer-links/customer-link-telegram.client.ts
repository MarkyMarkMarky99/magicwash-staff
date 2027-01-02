import { createHmac } from 'node:crypto'
import { z } from 'zod'
import type { LinkRequest, LinkVerification } from '../../shared/repositories/customer-identity.repository.js'
import { formatBangkokTimestamp } from '../../shared/utils/bangkok-timestamp.js'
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
  const base = process.env.CUSTOMER_APPROVAL_STAFF_URL?.trim() || 'https://staff.magicwash-laundry.com'
  if (!URL.canParse(base)) throw new Error('Invalid staff URL')
  const url = new URL(base)
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid staff URL')
  url.pathname = url.pathname.replace(/\/+$/, '') + '/'
  url.search = ''
  url.hash = '/customer-link-requests?request=' + request.id
  return [
    ...(soleMatch ? [[
      { text: 'โทรยืนยันแล้ว อนุมัติ', callback_data: callback(request, 'p') },
      { text: 'รู้จักลูกค้าจากแชต อนุมัติ', callback_data: callback(request, 'k') },
    ]] : []),
    [{ text: 'เปิดในแอปพนักงาน', url: url.href }, { text: 'ปฏิเสธ', callback_data: callback(request, 'r') }],
  ]
}

export class CustomerLinkTelegram {
  constructor(private readonly fetcher: typeof fetch = (...args) => fetch(...args)) {}

  async notice(request: LinkRequest, matches: readonly { customerCode: string }[]) {
    const codes = matches.map(match => match.customerCode).join(', ').slice(0, 2500)
    const result = await this.call('sendMessage', {
      chat_id: requireEnv('CUSTOMER_APPROVAL_TELEGRAM_CHAT_ID'),
      text: ['คำขอเชื่อมบัญชีลูกค้า', 'ช่องทาง ' + (request.platform === 'line' ? 'LINE' : 'Messenger'),
        request.name ?? '', 'เบอร์โทรลงท้าย ' + request.phone.slice(-4), 'รหัสลูกค้าที่ตรงกัน ' + (codes || '—')]
        .filter(Boolean).join('\n'),
      reply_markup: { inline_keyboard: mainButtons(request, matches.length === 1) },
    })
    return z.object({ message_id: z.number().int().positive().safe() }).parse(result).message_id
  }

  async confirm(request: LinkRequest, method: LinkVerification, telegramId: string) {
    await this.editButtons(request, [[
      { text: 'ยืนยันการอนุมัติ', callback_data: callback(request, actions[method].toUpperCase()) + ':' +
        confirmationProof(request.id, method, telegramId) },
      { text: 'ย้อนกลับ', callback_data: callback(request, 'b') },
    ]])
  }

  async restore(request: LinkRequest) {
    await this.editButtons(request, mainButtons(request, Boolean(request.telegram_customer_id)))
  }

  async answer(id: string, text: string, alert = false) {
    await this.call('answerCallbackQuery', { callback_query_id: id, text, show_alert: alert })
  }

  async close(request: LinkRequest, staffName: string, customerCode: string | null) {
    if (request.telegram_message_id === null || request.decided_at === null || request.status === 'open') return
    await this.call('editMessageText', {
      chat_id: requireEnv('CUSTOMER_APPROVAL_TELEGRAM_CHAT_ID'),
      message_id: Number(request.telegram_message_id),
      text: [
        request.status === 'approved' ? 'อนุมัติคำขอเชื่อมบัญชีแล้ว' : 'ปฏิเสธคำขอเชื่อมบัญชีแล้ว',
        'ช่องทาง ' + (request.platform === 'line' ? 'LINE' : 'Messenger'),
        ...(request.status === 'approved' && customerCode ? ['รหัสลูกค้า ' + customerCode] : []),
        'ดำเนินการโดย ' + staffName,
        'เวลาไทย ' + formatBangkokTimestamp(request.decided_at),
      ].join('\n'),
      reply_markup: { inline_keyboard: [] },
    })
  }

  async notifyCustomer(request: LinkRequest) {
    const text = 'เชื่อมบัญชีเรียบร้อยแล้วค่ะ ตอนนี้คุณสามารถเข้าใช้งานแอป MagicWash ได้แล้ว'
    if (request.platform === 'line') {
      await this.post('LINE', 'https://api.line.me/v2/bot/message/push', {
        to: request.platform_user_id, messages: [{ type: 'text', text }],
      }, requireEnv('LINE_MESSAGING_ACCESS_TOKEN'))
      return
    }
    await this.post('Messenger', 'https://graph.facebook.com/' + encodeURIComponent(request.account_key) + '/messages', {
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
    const response = await this.post('Telegram', 'https://api.telegram.org/bot' + token + '/' + method, body)
    const bodyResult = z.object({ ok: z.literal(true), result: z.unknown() }).safeParse(await response.json().catch(() => null))
    if (!bodyResult.success) {
      console.error('Customer link notification rejected', { provider: 'Telegram', status: response.status })
      throw new Error('Customer link notification failed')
    }
    return bodyResult.data.result
  }

  private async post(provider: 'Telegram' | 'LINE' | 'Messenger', url: string, body: object, bearer?: string) {
    const response = await this.fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}) },
      body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(5000),
    }).catch(() => { throw new Error('Customer link notification could not be sent') })
    if (!response.ok) {
      console.error('Customer link notification rejected', { provider, status: response.status })
      throw new Error('Customer link notification failed')
    }
    return response
  }
}

export const customerLinkTelegram = new CustomerLinkTelegram()
