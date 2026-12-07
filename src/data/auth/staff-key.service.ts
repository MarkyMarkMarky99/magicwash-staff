import {
  authKeySessionBodySchema, authKeySessionResponseSchema, authStaffKeyBodySchema, authStaffKeyResponseSchema,
} from '@contracts/auth/auth-api.schema'
import { apiSuccessSchema } from '@contracts/shared/api.schema'
import { apiPost } from '@/shared/api/api-client'

export async function createStaffKeySession(key: string) {
  const { data } = await apiPost('/api/auth/key-session', {
    data: { key }, requestSchema: authKeySessionBodySchema,
    responseSchema: apiSuccessSchema(authKeySessionResponseSchema), acceptedStatuses: [200],
  })
  return data
}

async function issueKey(staffId?: string) {
  const { data } = await apiPost('/api/auth/staff-key', {
    data: { staffId }, requestSchema: authStaffKeyBodySchema,
    responseSchema: apiSuccessSchema(authStaffKeyResponseSchema), acceptedStatuses: [200],
  })
  return data
}

export async function issueMyStaffKey(): Promise<string> {
  const { staffId, key } = await issueKey()
  globalThis.localStorage.setItem(`mw.staffKey.${staffId}`, key)
  return key
}

export function getSavedStaffKey(staffId: string): string | null {
  return globalThis.localStorage?.getItem(`mw.staffKey.${staffId}`) ?? null
}

export async function issueStaffKeyFor(staffId: string): Promise<string> {
  return (await issueKey(staffId)).key
}
