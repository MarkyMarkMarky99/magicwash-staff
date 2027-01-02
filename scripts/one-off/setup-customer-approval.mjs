import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline'

const STAFF = 'C:/MagicwashGemini/webapp-vue'
const BOT = 'C:/MagicwashAI/work/onboarding-lab'
const WEBHOOK = 'https://staff.magicwash-laundry.com/api/customer-link-telegram'

function run(command, cwd, input) {
  const result = spawnSync(command, { cwd, input, shell: true, encoding: 'utf8', windowsHide: true })
  return { ok: result.status === 0, out: (result.stdout ?? '') + (result.stderr ?? '') }
}

function question(text, hidden = false) {
  return new Promise((resolve) => {
    const terminal = createInterface({ input: process.stdin, output: process.stdout })
    terminal.question(text, (answer) => {
      terminal.close()
      if (hidden) process.stdout.write('\n')
      resolve(answer.trim())
    })
    if (hidden) terminal._writeToOutput = () => {}
  })
}

function stop(message) {
  console.error('\n' + message)
  process.exit(1)
}

if (!run('npx vercel whoami', STAFF).ok) stop('ยังไม่ได้ล็อกอิน Vercel ให้รัน npx vercel login แล้วเริ่มใหม่')
if (/not authenticated|not logged in/i.test(run('npx wrangler whoami', BOT).out)) stop('ยังไม่ได้ล็อกอิน Cloudflare ให้รัน npx wrangler login แล้วเริ่มใหม่')
console.log('✓ ล็อกอิน Vercel และ Cloudflare แล้ว')

const values = {
  SLIPOK_API_KEY: await question('วาง API key ของ SlipOK (จะไม่แสดงบนจอ): ', true),
  SLIPOK_ENDPOINT_URL: await question('วางลิงก์ API หรือเลขสาขาของ SlipOK (จะไม่แสดงบนจอ): ', true),
}
if (!values.SLIPOK_API_KEY) stop('ยังไม่ได้ใส่ API key ของ SlipOK')
const branch = values.SLIPOK_ENDPOINT_URL.split(/[?#]/)[0].split('/').filter(Boolean).at(-1) ?? ''
if (!/^[A-Za-z0-9_-]{1,128}$/.test(branch)) stop('อ่านเลขสาขา SlipOK จากลิงก์ไม่ได้')
values.SLIPOK_ENDPOINT_URL = 'https://api.slipok.com/api/line/apikey/' + branch
const quota = await fetch(values.SLIPOK_ENDPOINT_URL + '/quota', {
  headers: { 'x-authorization': values.SLIPOK_API_KEY }, redirect: 'error',
}).then((response) => response.json()).catch(() => null)
if (!quota?.success) stop('SlipOK ไม่ยอมรับ API key กับสาขานี้ ตรวจว่าเป็นคู่เดียวกัน')
console.log('✓ SlipOK ใช้งานได้')

const tokenIn = (text) => text.match(/\d{6,}:[\w-]{30,}/)?.[0]
let token
while (!token) {
  const typed = await question('คัดลอก token ของบอตจาก BotFather แล้วกด Enter ได้เลย (จะวางเองก็ได้ ไม่แสดงบนจอ): ', true)
  token = tokenIn(typed) ?? tokenIn(run('powershell -NoProfile -Command Get-Clipboard').out)
  if (!token) console.log('ยังไม่พบ token ในคลิปบอร์ด ไปคัดลอกจาก BotFather แล้วกลับมากด Enter อีกครั้ง')
}

async function telegram(method, body = {}) {
  const response = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null)
  const data = await response?.json().catch(() => null)
  if (!data?.ok) stop('Telegram ไม่ยอมรับคำสั่ง ' + method + (data?.description ? ': ' + data.description : ''))
  return data.result
}

const bot = await telegram('getMe')
const current = await telegram('getWebhookInfo')
if (current.url && current.url !== WEBHOOK) stop('บอต @' + bot.username + ' ถูกระบบอื่นใช้อยู่ กรุณาสร้างบอตใหม่')
await telegram('deleteWebhook')
console.log('✓ บอต @' + bot.username)
console.log('เพิ่มบอตเข้ากลุ่มพนักงาน แล้วพิมพ์ /start ในกลุ่ม กำลังรอ (สูงสุด 20 นาที)')

let chat
let offset = 0
for (const end = Date.now() + 1_200_000; !chat && Date.now() < end;) {
  const updates = await telegram('getUpdates', { offset, timeout: 20, allowed_updates: ['message', 'my_chat_member'] })
  for (const update of updates) {
    offset = update.update_id + 1
    const found = (update.message ?? update.my_chat_member)?.chat
    if (['group', 'supergroup'].includes(found?.type)) chat = found
  }
}
if (!chat) stop('ไม่พบกลุ่ม ลองรันใหม่แล้วพิมพ์ /start ในกลุ่ม')
if (!/^(y|yes|ใช่)$/i.test(await question('ใช้กลุ่ม "' + chat.title + '" ใช่ไหม (y/n): '))) stop('ยกเลิกแล้ว ยังไม่ได้ตั้งค่าอะไร')

const lineSecret = randomBytes(32).toString('base64url')
Object.assign(values, {
  CUSTOMER_APPROVAL_TELEGRAM_BOT_TOKEN: token,
  CUSTOMER_APPROVAL_TELEGRAM_CHAT_ID: String(chat.id),
  TELEGRAM_WEBHOOK_SECRET: randomBytes(32).toString('base64url'),
  CUSTOMER_BOT_SECRET_LINE: lineSecret,
  CUSTOMER_BOT_SECRET_MESSENGER: randomBytes(32).toString('base64url'),
})
for (const [name, value] of Object.entries(values)) {
  if (!run('npx vercel env add ' + name + ' production --force', STAFF, value).ok) {
    stop('ตั้งค่า ' + name + ' ใน Vercel ไม่สำเร็จ รันสคริปต์นี้ใหม่ได้')
  }
  console.log('✓ Vercel ' + name)
}
if (!run('npx wrangler secret put CUSTOMER_BOT_SECRET', BOT, lineSecret).ok) {
  stop('ตั้งค่าใน Cloudflare ไม่สำเร็จ รันสคริปต์นี้ใหม่ได้')
}
console.log('✓ Cloudflare CUSTOMER_BOT_SECRET')
await telegram('setWebhook', {
  url: WEBHOOK,
  secret_token: values.TELEGRAM_WEBHOOK_SECRET,
  allowed_updates: ['callback_query'],
  drop_pending_updates: true,
})
console.log('✓ เชื่อมปุ่ม Telegram')
console.log('\nเสร็จแล้ว กลับไปบอก Claude ว่า "ตั้งค่าแล้ว"')
