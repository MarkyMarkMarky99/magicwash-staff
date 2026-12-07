import type { z } from 'zod'
import type { authMeResponseSchema } from '@contracts/auth/auth-api.schema'
import { apiGet } from '@/shared/api/api-client'

export type StaffSession = z.infer<typeof authMeResponseSchema>

export function getCurrentStaff(): Promise<StaffSession> {
  // A new sign-in must validate its own credential even if a previous check is in flight.
  return apiGet<StaffSession>('/api/auth/me', { deduplicate: false })
}
