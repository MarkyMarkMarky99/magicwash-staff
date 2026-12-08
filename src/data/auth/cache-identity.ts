import { clearAllCached } from '@/shared/api/response-cache'

const STORAGE_KEY = 'mw.cacheIdentity'

let sessionIdentity: string | null = null

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/**
 * - `same`: this browser already cached data for this identity.
 * - `cleared`: another identity (or none known) cached data here before this page loaded; the
 *   cached responses were dropped.
 * - `switched`: the identity changed while this page was open, so stores may hold the previous
 *   account's data; cached responses were dropped and the caller must reload the page.
 */
export type CacheIdentityChange = 'same' | 'cleared' | 'switched'

/**
 * Binds cached Staff-scoped responses to one signed-in StaffId and role. Call it before the
 * session counts as signed in, so nothing reads the previous account's entries.
 */
export function applyCacheIdentity(staffId: string, role: string): CacheIdentityChange {
  const identity = `${staffId}:${role}`
  const store = storage()
  let stored: string | null = null
  try {
    stored = store?.getItem(STORAGE_KEY) ?? null
  } catch {
    stored = null
  }
  const previousInSession = sessionIdentity
  sessionIdentity = identity
  if (stored === identity && (previousInSession === null || previousInSession === identity)) return 'same'
  clearAllCached()
  try {
    store?.setItem(STORAGE_KEY, identity)
  } catch {
    // Without storage the next page load cannot compare identities; in-memory data was cleared.
  }
  return previousInSession !== null && previousInSession !== identity ? 'switched' : 'cleared'
}

export function resetCacheIdentityForTests(): void {
  sessionIdentity = null
}
