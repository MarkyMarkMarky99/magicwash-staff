import { computed, onScopeDispose, ref, watch } from 'vue'
import type { GarmentUpload } from '@/shared/composables/useGarmentPhotoUploads'
import { classifyIntakeGarments } from '@/features/orders/services/intake-ai.service'
import type { OrderIntakeGarment } from '@/features/orders/utils/order-intake-draft'
import { allGarmentUploadsDone, applyIntakeAiResults, formatElapsed, garmentsToAnalyse } from '@/features/orders/utils/order-intake-ai'

const AI_FAILED_NOTICE = 'AI could not analyse the photos. Choose the types by hand.'

export function useOrderIntakeAi(
  garments: () => readonly OrderIntakeGarment[],
  uploads: Readonly<Record<string, GarmentUpload>>,
  ready: () => boolean,
) {
  const running = ref(false)
  const photoCount = ref(0)
  const elapsedSeconds = ref(0)
  const notice = ref<string | null>(null)
  let timer: number | null = null
  let disposed = false

  const due = computed(() => ready() && !running.value
    && allGarmentUploadsDone(garments(), uploads)
    && garmentsToAnalyse(garments(), uploads).length > 0)

  function stopTimer(): void {
    if (timer !== null) window.clearInterval(timer)
    timer = null
  }

  async function run(): Promise<void> {
    const batch = garmentsToAnalyse(garments(), uploads)
    const tags = batch.map((garment) => garment.tag)
    const startedAt = Date.now()
    running.value = true
    photoCount.value = batch.length
    elapsedSeconds.value = 0
    notice.value = null
    timer = window.setInterval(() => { elapsedSeconds.value = (Date.now() - startedAt) / 1000 }, 1000)
    try {
      const results = await classifyIntakeGarments(batch)
      if (!disposed) applyIntakeAiResults(garments(), tags, results)
    } catch {
      if (!disposed) {
        applyIntakeAiResults(garments(), tags, [])
        notice.value = AI_FAILED_NOTICE
      }
    } finally {
      stopTimer()
      running.value = false
    }
  }

  watch(due, (isDue) => { if (isDue) void run() }, { immediate: true })

  onScopeDispose(() => {
    disposed = true
    stopTimer()
  })

  return {
    running,
    photoCount,
    elapsedLabel: computed(() => formatElapsed(elapsedSeconds.value)),
    notice,
    dismissNotice: () => { notice.value = null },
  }
}
