import { authKeySessionResponseSchema } from '@contracts/auth/auth-api.schema'
import type { z } from 'zod'

type StaffSession = z.infer<typeof authKeySessionResponseSchema>
const storageKey = 'mw.staffSession'

export function getStoredStaffSession(): StaffSession | null {
  try {
    const stored = globalThis.localStorage?.getItem(storageKey)
    if (!stored) return null
    const parsed = authKeySessionResponseSchema.safeParse(JSON.parse(stored))
    if (parsed.success && Date.parse(parsed.data.expiresAt) > Date.now()) return parsed.data
  } catch {
    // A malformed session is discarded below.
  }
  clearStaffSession()
  return null
}

export function saveStaffSession(session: StaffSession): void {
  globalThis.localStorage.setItem(storageKey, JSON.stringify(session))
}

export function clearStaffSession(): void {
  try { globalThis.localStorage?.removeItem(storageKey) } catch {}
}
