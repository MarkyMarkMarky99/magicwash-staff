import { z } from 'zod'
import { orderIntakeGarmentSchema } from '../order-intakes/order-intake-api.schema.js'

export const classifyIntakePhotosInputSchema = z.strictObject({
  garments: z.array(orderIntakeGarmentSchema).min(1).max(300)
    .refine(garments => new Set(garments.map(garment => garment.tag)).size === garments.length, 'Tags must be unique'),
})

export const classifyIntakePhotosStartedSchema = z.object({ runId: z.string().trim().min(1) })
export const classifyIntakePhotosResultSchema = z.object({
  tag: z.string(),
  itemId: z.string().nullable(),
})

export const classifyIntakePhotosRunSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('running') }),
  z.object({ status: z.literal('done'), results: z.array(classifyIntakePhotosResultSchema) }),
  z.object({ status: z.literal('failed'), error: z.unknown().optional() }),
])
