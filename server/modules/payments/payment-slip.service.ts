import { createHash } from 'node:crypto'
import { customerSlipSchema, invoiceSlipSchema, slipMaxBytes, slipResultSchema } from '../../../contracts/customer-app/customer-slip.schema.js'
import { ApiError } from '../../shared/http/api-error.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import { getPostgresPool } from '../../shared/repositories/postgres/pool.js'
import { inTransaction, lockTransaction } from '../../shared/repositories/postgres/transaction.js'
import { formatBangkokTimestamp } from '../../shared/utils/bangkok-timestamp.js'
import { getPaymentsRepository } from '../../sheets/Payments/Payments.repository.js'
import { customerReads } from '../customer-app/customer-read.service.js'
import { invoiceLinks } from '../invoice-links/invoice-links.service.js'
import { uploadPaymentSlip, verifyPaymentSlip, type SlipContentType } from './payment-slip-client.js'
import type { z } from 'zod'
import type { paymentsRowSchema } from '../../sheets/Payments/Payments.db-contract.js'

type Row = Partial<z.infer<typeof paymentsRowSchema>>
type Invoice = Awaited<ReturnType<typeof customerReads.invoice>>

export function withPaymentLock<T>(work: () => Promise<T>): Promise<T> {
  return inTransaction(getPostgresPool(), async (client) => {
    await client.query("SET LOCAL statement_timeout = '25s'")
    await client.query("SET LOCAL lock_timeout = '25s'")
    await lockTransaction(client, 'payments:slip')
    return work()
  })
}

function decodeImage(input: z.infer<typeof invoiceSlipSchema>): Buffer {
  const { proofFile, proofContentType } = input
  if (proofFile.length % 4 !== 0 || !(/^[A-Za-z0-9+/]+={0,2}$/.test(proofFile) || /^[A-Za-z0-9_-]+={0,2}$/.test(proofFile))) {
    throw ApiError.badRequest('Invalid slip encoding')
  }
  const bytes = Buffer.from(proofFile, 'base64')
  if (bytes.length > slipMaxBytes) throw ApiError.badRequest('Slip exceeds 1000000 bytes')
  const magic: Record<SlipContentType, boolean> = {
    'image/jpeg': bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')),
    'image/png': bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
    'image/webp': bytes.subarray(0, 4).equals(Buffer.from('RIFF')) && bytes.subarray(8, 12).equals(Buffer.from('WEBP')),
  }
  if (!magic[proofContentType]) throw ApiError.badRequest('Slip content does not match its image type')
  return bytes
}

function slipDigest(row: Row): string | null {
  if (row.created_by !== 'customer-app-slip') return null
  return /"sha256":"([0-9a-f]{64})"/.exec(row.slip_data ?? '')?.[1] ?? null
}

export function isVerifiedDuplicate(rows: readonly Row[], candidate: Row) {
  const digest = slipDigest(candidate)
  const reference = String(candidate.reference ?? '').trim().replace(/^'/, '')
  return rows.some(row => {
    if (row.status !== 'VERIFIED' || !(Number(row.amount) > 0) || row.deleted_at || (candidate.payment_id && row.payment_id === candidate.payment_id)) return false
    return (digest !== null && slipDigest(row) === digest) ||
      (reference !== '' && String(row.reference ?? '').trim().replace(/^'/, '') === reference)
  })
}

export class PaymentSlipService {
  constructor(
    private readonly repository: () => Pick<ReturnType<typeof getPaymentsRepository>, 'append' | 'readFresh'> = getPaymentsRepository,
    private readonly locked = withPaymentLock,
    private readonly upload = uploadPaymentSlip,
    private readonly verify = verifyPaymentSlip,
    private readonly readOwner = (number: string, customerId: string) => customerReads.invoice(number, customerId),
    private readonly readLink = (key: string | undefined) => invoiceLinks.view(key),
  ) {}

  async forCustomer(customerId: string, payload: unknown) {
    const { invoiceNumber, ...input } = parseOrThrow(customerSlipSchema, payload)
    return this.record(input, await this.readOwner(invoiceNumber, customerId))
  }

  async forLink(key: string | undefined, payload: unknown) {
    const invoice = await this.readLink(key)
    return this.record(parseOrThrow(invoiceSlipSchema, payload), invoice)
  }

  private async record(input: z.infer<typeof invoiceSlipSchema>, invoice: Invoice) {
    const bytes = decodeImage(input)
    const invoiceNumber = invoice.invoiceNumber
    if (!invoiceNumber) throw ApiError.notFound()
    const digest = createHash('sha256').update(bytes).digest('hex')
    const paymentId = 'pay_' + createHash('sha256').update(invoiceNumber).update('\0').update(digest).digest('hex')
    return this.locked(async () => {
      const repository = this.repository()
      const payments = await repository.readFresh()
      const existing = payments.find(payment => payment.payment_id === paymentId)
      if (existing) {
        return slipResultSchema.parse({
          paymentId, invoiceNumber, status: existing.status, amount: typeof existing.amount === 'number' ? existing.amount : null,
          reasonCode: existing.notes?.match(/^SLIP[A-Z0-9_]+/)?.[0] ?? null,
        })
      }
      const proofUrl = await this.upload(bytes, input.proofContentType)
      const verification = await this.verify(bytes)
      const row: Row = {
        payment_id: paymentId,
        invoice_number: invoiceNumber,
        method: 'BANK_TRANSFER',
        amount: verification.amount,
        paid_at: verification.paidAt,
        reference: verification.reference === null ? null : "'" + verification.reference,
        proof_url: proofUrl,
        slip_data: JSON.stringify({ sha256: digest, reasonCode: verification.reasonCode }),
        created_at: formatBangkokTimestamp(new Date()),
        created_by: 'customer-app-slip',
      }
      const reasonCode = isVerifiedDuplicate(payments, row) ? 'SLIP_DUPLICATE' : verification.reasonCode
      const status = reasonCode === null ? 'VERIFIED' : 'PENDING'
      await repository.append({ ...row, status, notes: reasonCode })
      return slipResultSchema.parse({ paymentId, invoiceNumber, status, amount: row.amount, reasonCode })
    })
  }
}

export const paymentSlips = new PaymentSlipService()
