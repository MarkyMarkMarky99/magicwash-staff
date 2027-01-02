import { z } from 'zod'
import { customerResourceIdSchema } from './customer-app-api.schema.js'

export const slipMaxBytes = 1_000_000
export const slipContentTypeSchema = z.enum(['image/jpeg', 'image/png', 'image/webp'])
export const invoiceSlipSchema = z.object({
  proofFile: z.string().min(4).max(Math.ceil(slipMaxBytes / 3) * 4),
  proofFilename: z.string().trim().min(1),
  proofContentType: z.string().trim().toLowerCase().pipe(slipContentTypeSchema),
}).strict()
export const customerSlipSchema = invoiceSlipSchema.extend({ invoiceNumber: customerResourceIdSchema })
export const slipResultSchema = z.object({
  paymentId: z.string(),
  invoiceNumber: z.string(),
  status: z.enum(['PENDING', 'VERIFIED', 'FAILED', 'CANCELLED']),
  amount: z.number().nullable(),
  reasonCode: z.string().nullable(),
})
