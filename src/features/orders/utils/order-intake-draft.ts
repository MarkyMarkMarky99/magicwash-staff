import type { GarmentUpload } from '@/shared/composables/useGarmentPhotoUploads'
import { serviceTypeSchema } from '@contracts/shared/service-type.schema'
import { serviceTypePresentation } from '@/shared/utils/service-type-labels'
import { sheetDateDaysBetween } from '@/shared/utils/sheet-date'
import type { OrderIntakeRow } from '@/features/orders/utils/order-intake-items'

export type OrderIntakeServiceType = (typeof serviceTypeSchema.options)[number]
export type OrderIntakeCategory = 'garments' | 'document' | 'belonging'
export type OrderIntakePhotoCategory = 'document' | 'belonging'

export const ORDER_INTAKE_DEFAULT_SERVICE_TYPE: OrderIntakeServiceType = 'WSIR'

const SERVICE_LABELS: Record<OrderIntakeServiceType, string> = {
  WSIR: 'Wash & Iron',
  IRON: 'Iron only',
  DRCL: 'Dry clean',
  WASH: 'Wash & Fold',
}

export const orderIntakeServiceOptions = serviceTypeSchema.options.map((value) => ({
  value,
  label: SERVICE_LABELS[value],
  icon: serviceTypePresentation[value].icon,
}))

export function orderIntakeServiceLabel(serviceType: OrderIntakeServiceType): string {
  return SERVICE_LABELS[serviceType]
}

export const orderIntakeCategories: readonly { key: OrderIntakeCategory, icon: string, name: string, hint: string }[] = [
  { key: 'garments', icon: 'checkroom', name: 'Garments', hint: 'Scan a tag, then take its photo' },
  { key: 'document', icon: 'description', name: 'Document', hint: 'Slip or customer form' },
  { key: 'belonging', icon: 'diamond', name: 'Customer assets', hint: 'Items found with the laundry' },
]

export const orderIntakePhotoCategories: readonly { key: OrderIntakePhotoCategory, icon: string, name: string }[] = [
  { key: 'document', icon: 'description', name: 'Document' },
  { key: 'belonging', icon: 'diamond', name: 'Customer assets' },
]

export interface OrderIntakePhoto {
  id: string
  category: OrderIntakePhotoCategory
  file: File
  previewUrl: string
}

export type OrderIntakeTypeSource = 'ai' | 'staff'

export interface OrderIntakeGarment {
  id: string
  tag: string
  previewUrl: string
  imageUrl: string | null
  photoId: string | null
  writeStatus: 'waiting' | 'saving' | 'saved' | 'failed' | 'removing'
  itemId: string | null
  typeSource: OrderIntakeTypeSource | null
  analysed: boolean
}

export interface OrderIntakeDraft {
  orderId: string | null
  customerId: string
  orderName: string
  note: string
  serviceType: OrderIntakeServiceType
  receivedDate: string
  dueDate: string
  garments: OrderIntakeGarment[]
  photos: OrderIntakePhoto[]
}

export interface OrderIntakeDetails {
  orderName: string
  note: string
  serviceType: OrderIntakeServiceType
  receivedDate: string
  dueDate: string
}

export function dueBeforeReceived(receivedDate: string, dueDate: string): boolean {
  const days = sheetDateDaysBetween(dueDate, receivedDate)
  return days !== null && days < 0
}

export function photosOf(photos: readonly OrderIntakePhoto[], category: OrderIntakePhotoCategory): OrderIntakePhoto[] {
  return photos.filter((photo) => photo.category === category)
}

export function garmentImageUrl(garment: OrderIntakeGarment, uploads: Readonly<Record<string, GarmentUpload>>): string | null {
  const upload = uploads[garment.id]
  return garment.imageUrl ?? (upload?.status === 'done' ? upload.url : null)
}

export interface OrderIntakeApproveState {
  garments: readonly OrderIntakeGarment[]
  photos: readonly OrderIntakePhoto[]
  rows: readonly OrderIntakeRow[]
  uploads: Readonly<Record<string, GarmentUpload>>
  aiRunning: boolean
  writesPending: boolean
}

/** The short reason Approve is disabled, or null when the order can be approved. */
export function orderApproveBlockReason(state: OrderIntakeApproveState): string | null {
  if (state.garments.length === 0) return 'Add at least one garment'
  if (state.writesPending) return 'Saving garment photos'
  if (state.garments.some(garment => garment.writeStatus === 'failed')) return 'A garment photo failed to save'
  if (state.aiRunning) return 'AI is analysing'
  const entries = [...state.garments.filter((garment) => !garment.photoId), ...state.photos]
  if (entries.some((entry) => state.uploads[entry.id]?.status === 'failed')) return 'A photo failed to upload'
  if (entries.some((entry) => state.uploads[entry.id]?.status !== 'done')) return 'Photos still uploading'
  if (state.garments.some((garment) => !garment.photoId)) return 'Saving garment photos'
  if (state.rows.some((row) => row.uncategorized)) return 'Choose a type for every garment'
  return null
}

export function canCreateOrder(state: OrderIntakeApproveState): boolean {
  return orderApproveBlockReason(state) === null
}
