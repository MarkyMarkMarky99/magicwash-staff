import type { GalleryPhoto } from '@/data/laundry-photos/laundry-photo.service'
import type { IntakeAiGarment, IntakeAiResult } from '@/features/orders/utils/order-intake-ai'

export interface PhotoAiLine { orderItemId: string, itemId: string | null }
export interface PhotoAiGroup { itemId: string, orderItemId: string | null, photoIds: string[] }
export interface PhotoAiPlan { groups: PhotoAiGroup[], unmatched: number }

const MAX_PHOTOS = 300

export function photosToAnalyse(photos: readonly GalleryPhoto[]): IntakeAiGarment[] {
  const seen = new Set<string>()
  const batch: IntakeAiGarment[] = []
  for (const photo of photos) {
    if (photo.orderItemId || !photo.tag || seen.has(photo.tag) || !/^https?:\/\//i.test(photo.imageUrl)) continue
    seen.add(photo.tag)
    batch.push({ tag: photo.tag, imageUrl: photo.imageUrl })
    if (batch.length === MAX_PHOTOS) break
  }
  return batch
}

export function planPhotoAssignments(
  photos: readonly GalleryPhoto[],
  sentTags: readonly string[],
  results: readonly IntakeAiResult[],
  lines: readonly PhotoAiLine[],
): PhotoAiPlan {
  const sent = new Set(sentTags)
  const itemByTag = new Map(results.map(result => [result.tag, result.itemId]))
  const lineByItem = new Map<string, string>()
  for (const line of lines) {
    if (line.itemId && !lineByItem.has(line.itemId)) lineByItem.set(line.itemId, line.orderItemId)
  }
  const groups = new Map<string, PhotoAiGroup>()
  let unmatched = 0
  for (const photo of photos) {
    if (photo.orderItemId || !photo.tag || !sent.has(photo.tag)) continue
    const itemId = itemByTag.get(photo.tag) ?? null
    if (itemId === null) {
      unmatched += 1
      continue
    }
    const group = groups.get(itemId) ?? { itemId, orderItemId: lineByItem.get(itemId) ?? null, photoIds: [] }
    group.photoIds.push(photo.id)
    groups.set(itemId, group)
  }
  return { groups: [...groups.values()], unmatched }
}
