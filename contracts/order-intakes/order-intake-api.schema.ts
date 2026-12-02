import { z } from 'zod'
import type { ModuleApiContract } from '../shared/module-api-contract.js'
import { orderServiceTypeSchema } from '../order-items/order-item-api.schema.js'
import { laundryTagIdSchema } from '../laundry-tag-prints/laundry-tag-print.schema.js'

export const orderIntakeIdSchema = z.string().trim().min(1)
export const orderIntakeEmptyBodySchema = z.strictObject({}).optional()

const headerSchema = z.object({
  receivedDate: z.string().date(),
  dueDate: z.string().date(),
  serviceType: orderServiceTypeSchema,
  orderName: z.string().trim().min(1).nullable().optional(),
  note: z.string().trim().min(1).nullable().optional(),
})

export const orderIntakeGarmentSchema = z.strictObject({
  tag: laundryTagIdSchema,
  imageUrl: z.string().min(1),
})

export const orderIntakeCreateSchema = headerSchema.extend({
  customerId: orderIntakeIdSchema,
  garment: orderIntakeGarmentSchema,
}).strict()

export const orderIntakeApproveSchema = headerSchema.extend({
  items: z.array(z.strictObject({
    itemId: orderIntakeIdSchema,
    tags: z.array(laundryTagIdSchema),
  })),
  images: z.array(z.strictObject({
    imageType: z.enum(['DOCUMENT', 'BELONGING']),
    imageUrl: z.string().min(1),
  })),
}).strict()

export const orderIntakePhotoResponseSchema = z.object({ photoId: orderIntakeIdSchema })
export const orderIntakeCreateResponseSchema = orderIntakePhotoResponseSchema.extend({ orderId: orderIntakeIdSchema })
export const orderIntakeCancelResponseSchema = z.object({ orderId: orderIntakeIdSchema, status: z.literal('CANCELLED') })
export const orderIntakeApproveResponseSchema = z.object({
  orderId: orderIntakeIdSchema,
  status: z.enum(['APPROVED', 'PENDING']),
  ticketsCreated: z.number().int().nonnegative(),
  failed: z.array(z.string()),
})

export const orderIntakeApiContract = {
  query: { list: z.never() },
  request: { create: orderIntakeCreateSchema, update: z.never() },
  response: { list: orderIntakeCreateResponseSchema, create: orderIntakeCreateResponseSchema },
} satisfies ModuleApiContract
