import type { z } from 'zod'
import type { classifyIntakePhotosInputSchema, classifyIntakePhotosResultSchema } from '@contracts/ai-gateway/classify-intake-photos-api.schema'
import type { GarmentUpload } from '@/shared/composables/useGarmentPhotoUploads'
import { garmentImageUrl, type OrderIntakeGarment } from '@/features/orders/utils/order-intake-draft'

export type IntakeAiGarment = z.infer<typeof classifyIntakePhotosInputSchema>['garments'][number]
export type IntakeAiResult = z.infer<typeof classifyIntakePhotosResultSchema>

export function garmentsToAnalyse(garments: readonly OrderIntakeGarment[], uploads: Readonly<Record<string, GarmentUpload>>): IntakeAiGarment[] {
  return garments.flatMap((garment) => {
    const imageUrl = garmentImageUrl(garment, uploads)
    return garment.itemId === null && !garment.analysed && imageUrl ? [{ tag: garment.tag, imageUrl }] : []
  })
}

export function applyIntakeAiResults(garments: readonly OrderIntakeGarment[], sentTags: readonly string[], results: readonly IntakeAiResult[]): void {
  const sent = new Set(sentTags)
  const itemIds = new Map(results.map((result) => [result.tag, result.itemId]))
  for (const garment of garments) {
    if (!sent.has(garment.tag)) continue
    garment.analysed = true
    const itemId = itemIds.get(garment.tag) ?? null
    if (itemId !== null && garment.typeSource !== 'staff') {
      garment.itemId = itemId
      garment.typeSource = 'ai'
    }
  }
}

export function formatElapsed(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
