import { z } from 'zod'
import { staffRoleSchema } from '../staff/staff-api.schema.js'
import type { ModuleApiContract } from '../shared/module-api-contract.js'

export const authMeResponseSchema = z.object({
  staffId: z.string(),
  email: z.string(),
  name: z.string(),
  role: staffRoleSchema,
})

export const authCardResponseSchema = z.object({ staffId: z.string(), name: z.string() })
export const authCardQuerySchema = z.object({ code: z.string().trim().min(1) })

export const staffKeySchema = z.string().regex(/^MWK-[A-Za-z0-9_-]{43}$/)
export const authKeySessionBodySchema = z.object({ key: z.string() }).strict()
export const authKeySessionResponseSchema = z.object({ token: z.string().min(1), expiresAt: z.string().datetime() })
export const authStaffKeyBodySchema = z.object({ staffId: z.string().trim().min(1).optional() }).strict()
export const authStaffKeyResponseSchema = z.object({ staffId: z.string(), key: staffKeySchema })

const authRequests = { create: z.never(), update: z.never(), keySession: authKeySessionBodySchema, staffKey: authStaffKeyBodySchema }
const authResponses = {
  list: authMeResponseSchema, detail: authMeResponseSchema, card: authCardResponseSchema,
  keySession: authKeySessionResponseSchema, staffKey: authStaffKeyResponseSchema,
}

export const authApiContract = {
  query: { list: z.object({}) },
  request: authRequests,
  response: authResponses,
} satisfies ModuleApiContract
