import { isEmployeeRole } from '@contracts/staff/staff-api.schema'
import { disablePushForSignOut, syncPush } from '@/data/team-agent/push-notifications'
import { defineStore } from 'pinia'
import { computed, onScopeDispose, ref, watch } from 'vue'
import type { User } from 'firebase/auth'
import { getCurrentStaff, type StaffSession } from './auth.service'
import { createStaffKeySession } from './staff-key.service'
import { clearStaffSession, getStoredStaffSession, saveStaffSession } from '@/shared/api/staff-session'
import { getMyStaff, type StaffDto } from '@/data/staff/staff.service'
import { setSignedInStaffId } from '@/shared/config/actor'
import { ApiError } from '@/shared/api/api-client'
import { applyCacheIdentity } from './cache-identity'
import { completeRedirectSignIn, onUserChanged, signInWithGoogle, signInWithGoogleRedirect, signOutUser } from '@/shared/api/firebase-auth'

/**
 * `unregistered`: Google session kept, no Staff row yet (must register).
 * `pending`: Staff row exists but is not approved (no role or inactive); not signed in as staff.
 */
export type AuthStatus = 'loading' | 'signedOut' | 'signedIn' | 'unregistered' | 'pending'

type SignInMethod = 'google' | 'staffKey'
const STAFF_KEY_ERROR = 'เข้าสู่ระบบด้วยคีย์พนักงานไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'

const CANCELLED_SIGN_IN_CODES = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request'])

function signInError(reason: unknown): string | null {
  const code = (reason as { code?: unknown } | null)?.code
  if (typeof code === 'string' && CANCELLED_SIGN_IN_CODES.has(code)) return null
  console.error('Google sign-in failed', reason)
  return `เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง (${typeof code === 'string' ? code : 'unknown'})`
}

export const useAuthStore = defineStore('auth', () => {
  const status = ref<AuthStatus>('loading')
  const staff = ref<StaffSession | null>(null)
  watch(staff, () => setSignedInStaffId(staff.value?.staffId ?? null), { immediate: true, flush: 'sync' })
  const pendingStaff = ref<StaffDto | null>(null)
  const email = ref<string | null>(null)
  const error = ref<string | null>(null)
  const signingIn = ref(false)
  const signInMethod = ref<SignInMethod | null>(null)
  const isAdmin = computed(() => status.value === 'signedIn' && staff.value?.role === 'admin')
  const role = computed(() => status.value === 'signedIn' ? staff.value?.role ?? null : null)
  let stopListening: (() => void) | undefined
  let sequence = 0
  let currentUser: User | null = null
  let pushSession: { key: string, controller: AbortController } | undefined
  let resolveReady: () => void = () => undefined
  const readyPromise = new Promise<void>((resolve) => {
    resolveReady = resolve
  })

  onScopeDispose(() => {
    sequence += 1
    stopListening?.()
    pushSession?.controller.abort()
  })

  async function rejectUser(message: string): Promise<void> {
    error.value = message
    await signOutUser()
  }

  function markSignedOut(): void {
    staff.value = null
    pendingStaff.value = null
    email.value = null
    signInMethod.value = null
    status.value = 'signedOut'
    resolveReady()
  }

  function markSignedIn(session: StaffSession, method: SignInMethod): void {
    // Cached Staff-scoped responses belong to one StaffId and role. A switch inside this page
    // also leaves the previous account's data in the stores, so the page starts over.
    const identityChange = applyCacheIdentity(session.staffId, session.role)
    staff.value = session
    pendingStaff.value = null
    if (method === 'staffKey') email.value = session.email || null
    error.value = null
    signInMethod.value = method
    status.value = 'signedIn'
    resolveReady()
    const pushKey = session.role === 'admin' || isEmployeeRole(session.role)
      ? `${session.staffId}:${session.role}` : undefined
    if (pushKey !== pushSession?.key) {
      pushSession?.controller.abort()
      pushSession = undefined
      if (pushKey) {
        const controller = new AbortController()
        pushSession = { key: pushKey, controller }
        void syncPush(controller.signal)
      }
    }
    if (identityChange === 'switched') globalThis.location?.reload()
  }

  async function checkStaffKeySession(id: number): Promise<void> {
    staff.value = null
    pendingStaff.value = null
    email.value = null
    signInMethod.value = null
    status.value = 'loading'
    const session = await getCurrentStaff()
    if (id === sequence) markSignedIn(session, 'staffKey')
  }

  function rejectStaffKey(id: number): void {
    if (id !== sequence) return
    clearStaffSession()
    error.value = STAFF_KEY_ERROR
    markSignedOut()
  }

  async function applyUser(user: User | null): Promise<void> {
    const id = ++sequence
    if (currentUser?.uid !== user?.uid) {
      pushSession?.controller.abort()
      pushSession = undefined
    }
    currentUser = user
    if (user === null) {
      try {
        if (getStoredStaffSession()) await checkStaffKeySession(id)
        else markSignedOut()
      } catch {
        rejectStaffKey(id)
      }
      return
    }

    signInMethod.value = 'google'
    email.value = user.email
    staff.value = null
    status.value = 'loading'
    try {
      const session = await getCurrentStaff()
      if (id !== sequence) return
      markSignedIn(session, 'google')
    } catch (reason) {
      if (id !== sequence) return
      if (reason instanceof ApiError && reason.status === 403) {
        await resolveForbiddenUser(user, id)
        return
      }
      await rejectUser('ตรวจสอบสิทธิ์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง')
    }
  }

  /** A 403 from /api/auth/me means "not allowed in yet": find out whether to register or wait. */
  async function resolveForbiddenUser(user: User, id: number): Promise<void> {
    try {
      const row = await getMyStaff()
      if (id !== sequence) return
      if (row.active && row.role !== null) {
        await rejectUser(`บัญชี ${user.email ?? ''} ไม่มีสิทธิ์ใช้งานระบบนี้`)
        return
      }
      markPending(row)
    } catch (reason) {
      if (id !== sequence) return
      if (reason instanceof ApiError && reason.status === 404) {
        staff.value = null
        pendingStaff.value = null
        error.value = null
        status.value = 'unregistered'
        resolveReady()
        return
      }
      await rejectUser('ตรวจสอบสิทธิ์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง')
    }
  }

  /** Enters the pending-approval state for a Staff row that is not yet usable. */
  function markPending(row: StaffDto): void {
    sequence += 1
    staff.value = null
    pendingStaff.value = row
    error.value = null
    status.value = 'pending'
    resolveReady()
  }

  /** Re-runs the session check for the current Google user. */
  async function recheck(): Promise<void> {
    if (currentUser !== null) await applyUser(currentUser)
  }

  /** Starts listening to Firebase and resolves once the first session check has settled. */
  function ready(): Promise<void> {
    if (!stopListening) {
      stopListening = onUserChanged((user) => void applyUser(user))
      completeRedirectSignIn().catch((reason) => {
        const message = signInError(reason)
        if (message !== null) error.value = message
      })
    }
    return readyPromise
  }

  async function signIn(): Promise<void> {
    if (signingIn.value) return
    error.value = null
    signingIn.value = true
    try {
      await signInWithGoogle()
    } catch (reason) {
      const code = (reason as { code?: unknown } | null)?.code
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithGoogleRedirect()
          return
        } catch (redirectReason) {
          reason = redirectReason
        }
      }
      const message = signInError(reason)
      if (message !== null) error.value = message
    } finally {
      signingIn.value = false
    }
  }

  async function signInWithStaffKey(key: string): Promise<void> {
    await ready()
    if (signingIn.value || status.value !== 'signedOut') return
    const id = ++sequence
    signingIn.value = true
    error.value = null
    try {
      const session = await createStaffKeySession(key)
      if (id !== sequence) return
      saveStaffSession(session)
      await checkStaffKeySession(id)
    } catch {
      rejectStaffKey(id)
    } finally {
      signingIn.value = false
    }
  }

  async function signOut(): Promise<void> {
    sequence += 1
    error.value = null
    pushSession?.controller.abort()
    if (pushSession || role.value === 'admin' || isEmployeeRole(role.value)) await disablePushForSignOut()
    pushSession = undefined
    clearStaffSession()
    if (signInMethod.value === 'staffKey') markSignedOut()
    await signOutUser()
  }

  return {
    status,
    staff,
    pendingStaff,
    email,
    error,
    signingIn,
    signInMethod,
    isAdmin,
    role,
    ready,
    signIn,
    signInWithStaffKey,
    signOut,
    markPending,
    recheck,
  }
})
