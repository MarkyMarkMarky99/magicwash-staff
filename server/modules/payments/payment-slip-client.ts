import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { slipContentTypeSchema } from '../../../contracts/customer-app/customer-slip.schema.js'
import { getGoogleStorageAccessToken } from '../../shared/repositories/google-auth.js'
import { formatBangkokTimestamp } from '../../shared/utils/bangkok-timestamp.js'
import { requireEnv } from '../../shared/utils/env.js'

export type SlipContentType = z.infer<typeof slipContentTypeSchema>

const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const

export async function uploadPaymentSlip(bytes: Buffer, contentType: SlipContentType) {
  const bucket = process.env.FIREBASE_STORAGE_BUCKET?.trim() || requireEnv('FIREBASE_PROJECT_ID').trim() + '.firebasestorage.app'
  const path = 'slips/' + new Date().toISOString().slice(0, 7).replace('-', '/') + '/' + randomUUID() + '.' + extensions[contentType]
  const token = randomUUID()
  const boundary = randomUUID()
  const metadata = { name: path, contentType, metadata: { firebaseStorageDownloadTokens: token } }
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`),
    bytes,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ])
  const response = await fetch('https://storage.googleapis.com/upload/storage/v1/b/' + encodeURIComponent(bucket) + '/o?uploadType=multipart', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + await getGoogleStorageAccessToken(), 'Content-Type': 'multipart/related; boundary=' + boundary },
    body: new Uint8Array(body),
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) {
    console.error('Slip upload failed', { provider: 'Google Cloud Storage', status: response.status })
    throw new Error('Slip upload failed')
  }
  return 'https://firebasestorage.googleapis.com/v0/b/' + encodeURIComponent(bucket) + '/o/' +
    encodeURIComponent(path) + '?alt=media&token=' + token
}

const slipPayload = z.object({
  amount: z.number().positive().max(Number.MAX_SAFE_INTEGER / 100).optional().nullable(),
  transRef: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/).optional().nullable(),
  transTimestamp: z.unknown(),
  transDate: z.unknown(),
  transTime: z.unknown(),
})

export interface SlipVerification {
  amount: number | null
  reference: string | null
  paidAt: string | null
  reasonCode: string | null
}

export async function verifyPaymentSlip(bytes: Buffer): Promise<SlipVerification> {
  const empty = { amount: null, reference: null, paidAt: null }
  try {
    const endpoint = new URL(requireEnv('SLIPOK_ENDPOINT_URL'))
    if (endpoint.origin !== 'https://api.slipok.com' || endpoint.username || endpoint.password ||
      !/^\/api\/line\/apikey\/[^/]+\/?$/.test(endpoint.pathname)) throw new Error('Invalid SlipOK endpoint')
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-authorization': requireEnv('SLIPOK_API_KEY') },
      body: JSON.stringify({ files: bytes.toString('base64'), log: true }),
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    })
    const payload = z.object({ success: z.boolean().optional(), code: z.number().int().optional(), data: z.unknown() })
      .parse(await response.json())
    const slip = slipPayload.safeParse(payload.data)
    const data = slip.success ? slip.data : null
    const timestamp = typeof data?.transTimestamp === 'string' ? Date.parse(data.transTimestamp) : NaN
    const date = typeof data?.transDate === 'string' ? data.transDate.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : null
    const time = typeof data?.transTime === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(data.transTime)
      ? data.transTime : null
    const paidAt = Number.isFinite(timestamp) ? formatBangkokTimestamp(new Date(timestamp))
      : time && z.string().date().safeParse(date).success ? date + ' ' + time : null
    const amount = data?.amount ?? null
    const reference = data?.transRef ?? null
    const success = response.ok && payload.success === true && payload.code === undefined && amount !== null
      && Math.abs(amount * 100 - Math.round(amount * 100)) < 0.00001 && reference !== null
    return { amount, reference, paidAt, reasonCode: success ? null : payload.code === undefined ? 'SLIPOK_INVALID_RESPONSE' : 'SLIPOK_' + payload.code }
  } catch {
    return { ...empty, reasonCode: 'SLIPOK_UNAVAILABLE' }
  }
}
