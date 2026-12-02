import { computed, ref } from 'vue'
import type { IntakeGarment } from '@/data/order-intakes/order-intake.service'
import type { OrderIntakeDraft, OrderIntakeGarment } from '@/features/orders/utils/order-intake-draft'

interface IntakeWrites {
  start(garment: IntakeGarment, onOrderStarted: (orderId: string) => void): Promise<{ orderId: string, photoId: string }>
  add(orderId: string, garment: IntakeGarment): Promise<{ photoId: string }>
  remove(orderId: string, photoId: string): Promise<unknown>
  cancel(orderId: string): Promise<unknown>
}

export function useOrderIntakeWrites(draft: OrderIntakeDraft, api: IntakeWrites) {
  let tail = Promise.resolve()
  let failedStart = false
  const pending = ref(0)
  const cancelling = ref(false)
  const saving = computed(() => pending.value > 0)
  const notice = ref<string | null>(null)

  function enqueue(write: () => Promise<void>): Promise<void> {
    pending.value += 1
    const operation = tail.then(write).finally(() => { pending.value -= 1 })
    tail = operation.catch(() => undefined)
    return operation
  }

  function save(garment: OrderIntakeGarment, imageUrl: string, retry = false): Promise<void> {
    if (cancelling.value || garment.writeStatus === 'saving' || garment.photoId) return Promise.resolve()
    garment.writeStatus = 'saving'
    garment.imageUrl = imageUrl
    return enqueue(async () => {
      try {
        const body = { tag: garment.tag, imageUrl }
        let result: { photoId: string }
        if (draft.orderId) {
          result = await api.add(draft.orderId, body)
        } else {
          if (failedStart && !retry) throw new Error('Retry a garment photo to start the order.')
          failedStart = true
          const started = await api.start(body, orderId => { draft.orderId = orderId })
          draft.orderId = started.orderId
          result = started
        }
        garment.photoId = result.photoId
        garment.writeStatus = 'saved'
      } catch (error) {
        garment.writeStatus = 'failed'
        notice.value = error instanceof Error ? error.message : 'Unable to save the garment photo'
      }
    })
  }

  function remove(garment: OrderIntakeGarment, discard: () => void): Promise<void> {
    if (cancelling.value || garment.writeStatus === 'saving' || garment.writeStatus === 'removing') return Promise.resolve()
    garment.writeStatus = 'removing'
    return enqueue(async () => {
      try {
        if (draft.orderId && garment.photoId) await api.remove(draft.orderId, garment.photoId)
        discard()
      } catch (error) {
        garment.writeStatus = 'saved'
        notice.value = error instanceof Error ? error.message : 'Unable to remove the garment photo'
      }
    })
  }

  async function cancel(leave: () => void): Promise<void> {
    if (cancelling.value) return
    cancelling.value = true
    try {
      await tail
      if (draft.orderId) await api.cancel(draft.orderId)
      leave()
    } catch (error) {
      notice.value = error instanceof Error ? error.message : 'Unable to cancel the order'
    } finally {
      cancelling.value = false
    }
  }

  return { save, remove, cancel, saving, cancelling, notice }
}
