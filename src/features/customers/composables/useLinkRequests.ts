import { computed, ref } from 'vue'
import {
  approveLinkRequest,
  listLinkRequests,
  rejectLinkRequest,
  type ApproveLinkInput,
  type LinkRequestDto,
} from '@/data/customer-links/customer-links.service'
import { ApiError } from '@/shared/api/api-client'

export type DecisionOutcome = 'done' | 'conflict' | 'failed' | 'busy'

export function useLinkRequests() {
  const requests = ref<LinkRequestDto[]>([])
  const loading = ref(true)
  const loaded = ref(false)
  const error = ref<string | null>(null)
  const submitting = ref(false)
  const decisionError = ref('')
  let sequence = 0

  const initialLoading = computed(() => loading.value && !loaded.value)

  async function load(): Promise<void> {
    const id = ++sequence
    loading.value = true
    try {
      const rows = await listLinkRequests()
      if (id !== sequence) return
      requests.value = rows
      loaded.value = true
      error.value = null
    } catch {
      if (id === sequence) error.value = 'Unable to load link requests. Pull down or retry.'
    } finally {
      if (id === sequence) loading.value = false
    }
  }

  async function submit(send: () => Promise<void>): Promise<DecisionOutcome> {
    if (submitting.value) return 'busy'
    submitting.value = true
    decisionError.value = ''
    try {
      await send()
      return 'done'
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 409) return 'conflict'
      decisionError.value = reason instanceof ApiError
        ? reason.message
        : 'Could not confirm the result. Reload the list before trying again.'
      return 'failed'
    } finally {
      submitting.value = false
    }
  }

  return {
    requests, loading, initialLoading, loaded, error, submitting, decisionError, load,
    approve: (id: string, input: ApproveLinkInput) => submit(() => approveLinkRequest(id, input)),
    reject: (id: string) => submit(() => rejectLinkRequest(id)),
  }
}
