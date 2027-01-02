import { z } from 'zod'
import { customerResourceIdSchema } from '../customer-app/customer-app-api.schema.js'

export const linkRequestIdSchema = z.string().uuid()
export const linkPlatformSchema = z.enum(['line', 'facebook_messenger'])
export const linkRequestSchema = z.object({
  phone: z.string().trim().max(30).regex(/^[0-9+() -]+$/).transform(value => value.replace(/\D/g, ''))
    .pipe(z.string().regex(/^\d{9,15}$/)),
  name: z.string().trim().min(1).max(100).optional(),
}).strict()
export const botLinkRequestSchema = linkRequestSchema.extend({ userId: z.string().min(1).max(64) })
export const linkAcknowledgement = { message: 'We have your request. The shop will check and reply here.' } as const
export const verificationMethodSchema = z.enum(['called_phone', 'known_chat'])
export const approveLinkSchema = z.object({
  customerId: customerResourceIdSchema,
  verificationMethod: verificationMethodSchema,
}).strict()
export const telegramUserIdSchema = z.string().regex(/^[1-9][0-9]{0,15}$/)
export const registerTelegramStaffSchema = z.object({
  telegramUserId: telegramUserIdSchema,
  staffId: z.string().trim().min(1).max(100),
}).strict()
export const unlinkLinkResultSchema = z.object({ unlinked: z.literal(true) })
export const linkedAccountSchema = z.object({
  id: linkRequestIdSchema,
  platform: z.string(),
  accountKey: z.string(),
  userId: z.string(),
  verifiedAt: z.string(),
  verifiedBy: z.string(),
  verificationMethod: z.string(),
})
export const linkRequestListSchema = z.array(z.object({
  id: linkRequestIdSchema,
  platform: linkPlatformSchema,
  name: z.string().nullable(),
  phone: z.string(),
  createdAt: z.string(),
  prospectHasProfile: z.boolean(),
  matches: z.array(z.object({
    customerId: z.string(),
    customerCode: z.string(),
    customerName: z.string(),
    lastOrderDate: z.string().nullable(),
    hasProfile: z.boolean(),
    profileConflict: z.object({ customerProfile: z.string(), prospectProfile: z.string() }).nullable(),
    accounts: z.array(linkedAccountSchema),
  })),
}))
export const linkDecisionSchema = z.object({
  id: linkRequestIdSchema,
  status: z.enum(['approved', 'rejected']),
  decidedAt: z.string(),
  decidedBy: z.string(),
  customerId: z.string().nullable(),
})

export const telegramCallbackSchema = z.object({
  callback_query: z.object({
    id: z.string().min(1).max(100),
    from: z.object({ id: z.number().int().positive().safe() }),
    message: z.object({
      message_id: z.number().int().positive().safe(),
      chat: z.object({ id: z.number().int().safe() }),
    }),
    data: z.string().min(1).max(64),
  }),
})
