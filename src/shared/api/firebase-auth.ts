import { GoogleAuthProvider, getRedirectResult, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut, type User } from 'firebase/auth'
import { currentOperatorId } from '@/shared/config/actor'
import { auth } from '@/firebase'
import { clearStaffSession, getStoredStaffSession } from './staff-session'

let firstState: Promise<User | null> | null = null

/** Resolves once Firebase has restored (or ruled out) the persisted session. */
export function authReady(): Promise<User | null> {
  firstState ??= new Promise((resolve) => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      unsubscribe()
      resolve(user)
    })
  })
  return firstState
}

export function onUserChanged(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback)
}

function googleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  return provider
}

export async function signInWithGoogle(): Promise<void> {
  await signInWithPopup(auth, googleProvider())
}

/** Starts Google sign-in by redirecting the page. */
export async function signInWithGoogleRedirect(): Promise<void> {
  await signInWithRedirect(auth, googleProvider())
}

/** Completes Google sign-in after returning from a redirect. */
export async function completeRedirectSignIn(): Promise<void> {
  if (typeof window !== 'undefined') await getRedirectResult(auth)
}

export async function signOutUser(): Promise<void> {
  await signOut(auth)
}

/** `fetch` with the active Firebase or Staff session attached as a Bearer token. */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await authReady()
  const savedSession = getStoredStaffSession()
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : savedSession?.token
  const headers = new Headers(init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const operatorId = currentOperatorId()
  if (operatorId) headers.set('X-Operator-Id', operatorId)
  const response = await fetch(input, { ...init, headers })
  if (response.status === 401 && savedSession && getStoredStaffSession()?.token === savedSession.token) {
    clearStaffSession()
  }
  return response
}
