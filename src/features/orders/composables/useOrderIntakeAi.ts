import { computed, onScopeDispose, ref, watch } from 'vue'
import type { GarmentUpload } from '@/shared/composables/useGarmentPhotoUploads'
import type { OrderIntakeGarment } from '@/features/orders/utils/order-intake-draft'
import {
  applyIntakeAiResults, formatElapsed, garmentsToAnalyse, type IntakeAiGarment, type IntakeAiResult,
} from '@/features/orders/utils/order-intake-ai'

const AI_FAILED_NOTICE = 'AI could not analyse the photos. Choose the types by hand.'

export function useOrderIntakeAi(
  garments: () => readonly OrderIntakeGarment[],
  uploads: Readonly<Record<string, GarmentUpload>>,
  ready: () => boolean,
  classify: (batch: readonly IntakeAiGarment[], signal: AbortSignal) => Promise<IntakeAiResult[]>,
) {
  const running = ref(false)
  const requested = ref(false)
  const photoCount = ref(0)
  const elapsedSeconds = ref(0)
  const notice = ref<string | null>(null)
  const controller = new AbortController()
  const hasUncategorized = computed(() => garments().some(garment => garment.itemId === null))
  const canRequest = computed(() => ready() && !running.value && hasUncategorized.value)

  function request(retry = false): void {
    if (retry) {
      for (const garment of garments()) {
        if (garment.itemId === null) garment.analysed = false
      }
    }
    requested.value = true
  }

  async function run(): Promise<void> {
    requested.value = false
    const batch = garmentsToAnalyse(garments(), uploads)
    if (batch.length === 0) return
    const tags = batch.map(garment => garment.tag)
    const tagSet = new Set(tags)
    const sentIds = new Set(garments().filter(garment => tagSet.has(garment.tag)).map(garment => garment.id))
    const merge = (results: IntakeAiResult[]) => {
      if (!controller.signal.aborted) {
        applyIntakeAiResults(garments().filter(garment => sentIds.has(garment.id)), tags, results)
      }
    }

    const startedAt = Date.now()
    running.value = true
    photoCount.value = batch.length
    elapsedSeconds.value = 0
    notice.value = null
    const timer = setInterval(() => { elapsedSeconds.value = (Date.now() - startedAt) / 1000 }, 1000)
    try {
      merge(await classify(batch, controller.signal))
    } catch {
      if (!controller.signal.aborted) {
        merge([])
        notice.value = AI_FAILED_NOTICE
      }
    } finally {
      clearInterval(timer)
      running.value = false
    }
  }

  watch(() => requested.value && ready() && !running.value, (due) => { if (due) void run() })
  onScopeDispose(() => controller.abort())

  return {
    running,
    canRequest,
    hasUncategorized,
    request,
    photoCount,
    elapsedLabel: computed(() => formatElapsed(elapsedSeconds.value)),
    notice,
    dismissNotice: () => { notice.value = null },
  }
}
