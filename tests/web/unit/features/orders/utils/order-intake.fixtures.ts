import type { OrderIntakeGarment, OrderIntakePhoto, OrderIntakeTypeSource } from '@/features/orders/utils/order-intake-draft'

export function garment(tag: string, itemId: string | null = null, typeSource: OrderIntakeTypeSource | null = null, analysed = false): OrderIntakeGarment {
  return {
    id: `g-${tag}`, tag, previewUrl: `blob:${tag}`, imageUrl: null, photoId: null,
    writeStatus: 'waiting', itemId, typeSource, analysed,
  }
}

export function photo(id: string, category: OrderIntakePhoto['category'] = 'document'): OrderIntakePhoto {
  return { id, category, file: new File([], `${id}.jpg`), previewUrl: `blob:${id}` }
}

export function doneUploads(...ids: string[]): Record<string, { status: 'done', url: string }> {
  return Object.fromEntries(ids.map((id) => [id, { status: 'done' as const, url: `https://firebasestorage.googleapis.com/${id}.jpg` }]))
}
