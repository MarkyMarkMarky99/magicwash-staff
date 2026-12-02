import { markRaw, onScopeDispose, reactive } from 'vue'
import { defaultOrderDates } from '@/features/orders/utils/corporate-order-draft'
import {
  ORDER_INTAKE_DEFAULT_SERVICE_TYPE,
  type OrderIntakeDraft,
  type OrderIntakeGarment,
  type OrderIntakePhotoCategory,
} from '@/features/orders/utils/order-intake-draft'

export function useOrderIntakeDraft(customerId: () => string) {
  const draft = reactive<OrderIntakeDraft>({
    orderId: null,
    customerId: customerId(),
    orderName: '',
    note: '',
    serviceType: ORDER_INTAKE_DEFAULT_SERVICE_TYPE,
    ...defaultOrderDates(),
    garments: [],
    photos: [],
  })
  let sequence = 0
  let garmentSequence = 0

  function garmentOf(tag: string): OrderIntakeGarment | undefined {
    return draft.garments.find((garment) => garment.tag === tag)
  }

  function addGarment(tag: string, file: File): string {
    const id = `garment-${++garmentSequence}`
    draft.garments.push({
      id,
      tag,
      previewUrl: URL.createObjectURL(file),
      imageUrl: null,
      photoId: null,
      writeStatus: 'waiting',
      itemId: null,
      typeSource: null,
      analysed: false,
    })
    return id
  }

  function setGarmentItem(tag: string, itemId: string | null): void {
    const garment = garmentOf(tag)
    if (!garment) return
    garment.itemId = itemId
    garment.typeSource = itemId === null ? null : 'staff'
  }

  function addPhoto(category: OrderIntakePhotoCategory, file: File): string {
    const photo = {
      id: `intake-${++sequence}`,
      category,
      file: markRaw(file),
      previewUrl: URL.createObjectURL(file),
    }
    draft.photos.push(photo)
    return photo.id
  }

  function removePhoto(id: string): void {
    const photo = draft.photos.find((entry) => entry.id === id)
    if (!photo) return
    URL.revokeObjectURL(photo.previewUrl)
    draft.photos = draft.photos.filter((entry) => entry.id !== id)
  }

  function removeGarment(garment: OrderIntakeGarment): void {
    if (garment.previewUrl.startsWith('blob:')) URL.revokeObjectURL(garment.previewUrl)
    draft.garments = draft.garments.filter((entry) => entry.id !== garment.id)
  }

  onScopeDispose(() => {
    for (const photo of draft.photos) URL.revokeObjectURL(photo.previewUrl)
    for (const garment of draft.garments) {
      if (garment.previewUrl.startsWith('blob:')) URL.revokeObjectURL(garment.previewUrl)
    }
  })

  return { draft, addGarment, removeGarment, setGarmentItem, addPhoto, removePhoto }
}
