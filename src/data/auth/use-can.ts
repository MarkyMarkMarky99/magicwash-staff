import { can } from '@shared/permissions/permission-table'
import type { CanCheck } from '@/shared/can-check'
import { useAuthStore } from './auth.store'

/**
 * `can()` bound to the signed-in role. Call the result inside a template or a computed so it
 * re-evaluates when the role changes; a signed-out or pending account can do nothing.
 */
export function useCan(): CanCheck {
  const authStore = useAuthStore()
  return (method, path) => can(authStore.role, method, path)
}
