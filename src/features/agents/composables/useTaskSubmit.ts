import { ref } from 'vue'
import { classifyTaskSubmitError, type TaskSubmitOutcome } from '../utils/task-submit'

export type TaskSubmitResult<T> =
  | { kind: 'success'; value: T }
  | { kind: 'failed'; outcome: TaskSubmitOutcome; message: string }
  | { kind: 'busy' }

export function useTaskSubmit() {
  const requestId = ref(crypto.randomUUID())
  const saving = ref(false)
  const locked = ref(false)
  const notice = ref<string | null>(null)

  async function run<T>(send: (requestId: string) => Promise<T>): Promise<TaskSubmitResult<T>> {
    if (saving.value) return { kind: 'busy' }
    saving.value = true
    notice.value = null
    try {
      return { kind: 'success', value: await send(requestId.value) }
    } catch (reason) {
      const failure = classifyTaskSubmitError(reason)
      notice.value = failure.message
      if (failure.outcome === 'ambiguous') locked.value = true
      else requestId.value = crypto.randomUUID()
      return { kind: 'failed', ...failure }
    } finally {
      saving.value = false
    }
  }

  return { requestId, saving, locked, notice, run }
}
