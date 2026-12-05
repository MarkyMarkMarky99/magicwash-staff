import { computed, onScopeDispose, ref } from 'vue'
import { createOrderItem } from '@/data/order-items/order-item.service'
import { reassignLaundryPhotos, type GalleryPhoto } from '@/data/laundry-photos/laundry-photo.service'
import type { ItemDto } from '@/data/items/items.service'
import { classifyIntakeGarments } from '@/features/orders/services/intake-ai.service'
import { formatElapsed } from '@/features/orders/utils/order-intake-ai'
import { photosToAnalyse, planPhotoAssignments, type PhotoAiLine } from '@/features/orders/utils/order-photo-ai'
import { currentActor } from '@/shared/config/actor'

interface PhotoAiOrder { orderId: string, lines: readonly PhotoAiLine[] }

export function useOrderPhotoAi(
  order: () => PhotoAiOrder | null,
  photos: () => readonly GalleryPhoto[],
  catalog: () => Promise<readonly ItemDto[]>,
  refresh: (orderId: string) => Promise<void>,
) {
  const running = ref(false)
  const photoCount = ref(0)
  const elapsedSeconds = ref(0)
  const notice = ref<{ message: string, success: boolean } | null>(null)
  let controller = new AbortController()
  const pendingCount = computed(() => photosToAnalyse(photos()).length)

  async function run(): Promise<void> {
    const target = order()
    if (!target || running.value) return
    const snapshot = [...photos()]
    const batch = photosToAnalyse(snapshot)
    if (batch.length === 0) {
      notice.value = { message: 'No unassigned garment photos to analyse.', success: false }
      return
    }
    controller = new AbortController()
    const startedAt = Date.now()
    running.value = true
    photoCount.value = batch.length
    elapsedSeconds.value = 0
    notice.value = null
    const timer = setInterval(() => { elapsedSeconds.value = (Date.now() - startedAt) / 1000 }, 1000)
    try {
      const results = await classifyIntakeGarments(batch, controller.signal)
      if (controller.signal.aborted) return
      const plan = planPhotoAssignments(snapshot, batch.map(garment => garment.tag), results, target.lines)
      const names = new Map((await catalog()).map(item => [item.id, item.displayNameTh]))
      const actor = currentActor()
      let grouped = 0
      for (const group of plan.groups) {
        const orderItemId = group.orderItemId ?? (await createOrderItem({
          orderId: target.orderId,
          itemId: group.itemId,
          description: names.get(group.itemId) ?? null,
          quantity: group.photoIds.length,
          price: null,
          specialInstructions: null,
          createdBy: actor,
        })).orderItemId
        await reassignLaundryPhotos({ photoIds: group.photoIds, orderItemId, updatedBy: actor })
        grouped += group.photoIds.length
      }
      const left = plan.unmatched > 0 ? ` ${plan.unmatched} left for you to choose.` : ''
      notice.value = { message: `AI grouped ${grouped} of ${grouped + plan.unmatched} photos.${left}`, success: true }
    } catch {
      if (!controller.signal.aborted) {
        notice.value = { message: 'AI could not finish. Photos not grouped yet stay unassigned.', success: false }
      }
    } finally {
      clearInterval(timer)
      running.value = false
      if (!controller.signal.aborted) await refresh(target.orderId)
    }
  }

  function cancel(): void {
    controller.abort()
    notice.value = null
  }

  onScopeDispose(() => controller.abort())

  return {
    running,
    pendingCount,
    photoCount,
    elapsedLabel: computed(() => formatElapsed(elapsedSeconds.value)),
    notice,
    run,
    cancel,
    dismissNotice: () => { notice.value = null },
  }
}
