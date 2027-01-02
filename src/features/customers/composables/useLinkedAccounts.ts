import { onActivated, ref, watch } from 'vue'
import { listLinkedAccounts, unlinkAccount, type LinkedAccountDto } from '@/data/customer-links/customer-links.service'
import { ApiError } from '@/shared/api/api-client'

export function useLinkedAccounts(customerId: () => string) {
  const accounts = ref<LinkedAccountDto[]>([])
  const loading = ref(true)
  const loaded = ref(false)
  const error = ref<string | null>(null)
  const unlinking = ref(false)
  const unlinkError = ref('')
  let sequence = 0
  let activatedBefore = false

  async function load(): Promise<void> {
    const id = ++sequence
    loading.value = true
    error.value = null
    try {
      const rows = await listLinkedAccounts(customerId())
      if (id !== sequence) return
      accounts.value = rows
      loaded.value = true
    } catch {
      if (id === sequence) error.value = 'Unable to load linked accounts.'
    } finally {
      if (id === sequence) loading.value = false
    }
  }

  async function unlink(identityId: string): Promise<boolean> {
    if (unlinking.value) return false
    const owner = customerId()
    unlinking.value = true
    unlinkError.value = ''
    try {
      await unlinkAccount(owner, identityId)
    } catch (reason) {
      if (!(reason instanceof ApiError && (reason.status === 404 || reason.status === 409))) {
        unlinkError.value = 'Could not unlink. Please try again.'
        return false
      }
    } finally {
      unlinking.value = false
    }
    if (owner === customerId()) await load()
    return true
  }

  watch(customerId, () => {
    accounts.value = []
    loaded.value = false
    unlinkError.value = ''
    void load()
  }, { immediate: true })

  onActivated(() => {
    if (activatedBefore) void load()
    activatedBefore = true
  })

  return { accounts, loading, loaded, error, unlinking, unlinkError, load, unlink }
}
