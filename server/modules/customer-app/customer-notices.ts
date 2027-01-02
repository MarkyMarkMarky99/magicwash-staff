import { requireEnv } from '../../shared/utils/env.js'

interface Contact {
  customerName: string
  customerIndex: string
  phone: string | null
  address: string | null
}

function html(value: string | null) {
  return (value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function displayDate(value: string | null) {
  return value?.split('-').reverse().join('/') ?? ''
}

export class CustomerNotices {
  constructor(private readonly request: typeof fetch = (...args) => fetch(...args)) {}

  async registered(customer: Contact & { registeredDate: string | null }, lineId: string, sendWelcome = true) {
    await Promise.all([
      this.bestEffort('registration-telegram', () => this.telegram([
        '<b>ลูกค้าใหม่</b>',
        'Label: <b>' + html(customer.customerIndex) + '</b>',
        '',
        'ชื่อ: ' + html(customer.customerName),
        'เบอร์: ' + html(customer.phone),
        'ที่อยู่: ' + html(customer.address),
        '',
        'ลงทะเบียน: ' + displayDate(customer.registeredDate),
      ].join('\n'))),
      ...(sendWelcome ? [this.bestEffort('registration-line', () => this.post('LINE', 'https://api.line.me/v2/bot/message/push', {
        to: lineId,
        messages: [{ type: 'text', text: [
          'ลูกค้าใหม่', '',
          'ชื่อ: ' + customer.customerName,
          'รหัสสมาชิก: ' + customer.customerIndex,
          'เบอร์: ' + (customer.phone ?? ''),
          'ที่อยู่: ' + (customer.address ?? ''),
        ].join('\n') }],
      }, { Authorization: 'Bearer ' + requireEnv('LINE_MESSAGING_ACCESS_TOKEN') }))] : []),
    ])
  }

  async appointmentChanged(action: 'requested' | 'moved' | 'cancelled', customer: Contact, appointment: {
    appointmentId: string; appointmentType: string; appointmentDate: string; timeSlot: string; notes: string | null
  }) {
    const titles = {
      requested: 'คำขอนัดหมายใหม่ — รอการยืนยัน',
      moved: 'ลูกค้าเลื่อนนัดหมาย — รอการยืนยัน',
      cancelled: 'ลูกค้ายกเลิกนัดหมาย',
    }
    await this.bestEffort('booking-telegram-' + action, () => this.telegram([
      '<b>' + titles[action] + '</b>',
      'ID: ' + html(appointment.appointmentId),
      '',
      'ลูกค้า: <b>' + html(customer.customerName) + '</b> (' + html(customer.customerIndex) + ')',
      'เบอร์: ' + html(customer.phone),
      'ที่อยู่: ' + html(customer.address),
      '',
      'ประเภท: ' + (appointment.appointmentType === 'DELIVERY' ? 'ส่งผ้า' : 'รับผ้า'),
      'วันที่: ' + displayDate(appointment.appointmentDate),
      'เวลา: ' + html(appointment.timeSlot),
      ...(appointment.notes ? ['หมายเหตุ: ' + html(appointment.notes)] : []),
    ].join('\n')))
  }

  private async telegram(text: string) {
    const url = 'https://api.telegram.org/bot' + requireEnv('CUSTOMER_TELEGRAM_BOT_TOKEN') + '/sendMessage'
    const chatIds = requireEnv('CUSTOMER_TELEGRAM_CHAT_IDS').split(',').map((id) => id.trim()).filter(Boolean)
    if (!chatIds.length) throw new Error('No staff chat configured')
    const results = await Promise.allSettled(chatIds.map((chat_id) => this.post('Telegram', url, { chat_id, text, parse_mode: 'HTML' })))
    if (results.some((result) => result.status === 'rejected')) throw new Error('Telegram send failed')
  }

  private async post(provider: 'LINE' | 'Telegram', url: string, body: object, headers?: Record<string, string>) {
    const response = await this.request(url, {
      method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers },
      signal: AbortSignal.timeout(5000), redirect: 'error',
    })
    if (!response.ok) {
      console.error('Customer notice rejected', { provider, status: response.status })
      throw new Error('Notice send failed')
    }
  }

  private async bestEffort(notice: string, send: () => Promise<void>) {
    try {
      await send()
    } catch {
      console.error('Customer notice failed', { notice })
    }
  }
}

export const customerNotices = new CustomerNotices()
