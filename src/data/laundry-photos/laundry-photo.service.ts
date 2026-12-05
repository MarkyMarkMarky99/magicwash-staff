import type { z } from 'zod'
import { laundryTagIdSchema } from '@contracts/laundry-tag-prints/laundry-tag-print.schema'
import {
  MAX_LAUNDRY_PHOTOS_PER_PAGE,
  laundryPhotoCreateSchema,
  laundryPhotoListQuerySchema,
  laundryPhotoResponseSchema,
  laundryPhotoUpdateSchema,
  laundryPhotoReassignSchema,
  laundryPhotoReassignResponseSchema,
} from '@contracts/laundry-photos/laundry-photo-api.schema'
import { apiGetList, apiPatch, apiPost } from '@/shared/api/api-client'
import { uploadToStorage } from '@/shared/api/firebase-storage'
import { invalidate } from '@/shared/api/response-cache'
import { normalizeGarmentTagId } from '@/shared/utils/garment-tag-id'

export type ReassignLaundryPhotoPayload = z.infer<typeof laundryPhotoUpdateSchema>
export type CreateLaundryPhotoPayload = z.infer<typeof laundryPhotoCreateSchema>
type LaundryPhotoDto = z.infer<typeof laundryPhotoResponseSchema>
type LaundryPhotoReassignPayload = z.infer<typeof laundryPhotoReassignSchema>
type LaundryPhotoReassignResponse = z.infer<typeof laundryPhotoReassignResponseSchema>
export interface GalleryPhoto {
  id: string
  orderItemId: string | null
  tag?: string | null
  imageUrl: string
  notes: string | null
}

const LAUNDRY_PHOTOS_ENDPOINT = '/api/laundry-photos'

export async function listIntakeLaundryPhotos(orderId: string) {
  const photos: { photoId: string, tag: string, imageUrl: string }[] = []
  for (let page = 1; ; page += 1) {
    const { items } = await apiGetList<LaundryPhotoDto>(LAUNDRY_PHOTOS_ENDPOINT, {
      query: { orderId, page },
      querySchema: laundryPhotoListQuerySchema,
      requireFresh: true,
    })
    for (const row of items) {
      if (row.deletedAt) continue
      const tag = laundryTagIdSchema.safeParse(normalizeGarmentTagId(row.itemId))
      if (!tag.success || !row.imageUrl || !row.laundryPhotoId) {
        throw new Error('This order contains a photo with a missing tag, URL or ID. Open order detail to review it.')
      }
      photos.push({ photoId: row.laundryPhotoId, tag: tag.data, imageUrl: row.imageUrl })
    }
    if (items.length < MAX_LAUNDRY_PHOTOS_PER_PAGE) return photos
  }
}

function normalizePhotos(photos: LaundryPhotoDto[]): GalleryPhoto[] {
  return photos.flatMap(photo => (
    photo.imageUrl && !photo.deletedAt
      ? [{ id: photo.laundryPhotoId, orderItemId: photo.orderItemId, tag: normalizeGarmentTagId(photo.itemId), imageUrl: photo.imageUrl, notes: photo.notes }]
      : []
  ))
}

export async function listLaundryPhotos(
  orderId: string,
  onFresh?: (photos: GalleryPhoto[]) => void,
): Promise<GalleryPhoto[]> {
  const { items } = await apiGetList<LaundryPhotoDto>(LAUNDRY_PHOTOS_ENDPOINT, {
    query: { orderId },
    querySchema: laundryPhotoListQuerySchema,
    onFresh: onFresh
      ? ({ items: freshItems }) => onFresh(
          normalizePhotos(freshItems),
        )
      : undefined,
  })
  return normalizePhotos(items)
}

function tagIdsFromPhotos(photos: LaundryPhotoDto[]): Set<string> {
  const tagIds = new Set<string>()
  for (const photo of photos) {
    if (photo.deletedAt) continue
    const tagId = normalizeGarmentTagId(photo.itemId)
    if (tagId !== null) tagIds.add(tagId)
  }
  return tagIds
}

export async function listLaundryPhotoTagIds(
  orderId: string,
  onFresh?: (tagIds: Set<string>) => void,
): Promise<Set<string>> {
  const tagIds = new Set<string>()
  let page = 1
  while (true) {
    const { items } = await apiGetList<LaundryPhotoDto>(LAUNDRY_PHOTOS_ENDPOINT, {
      query: page === 1 ? { orderId } : { orderId, page },
      querySchema: laundryPhotoListQuerySchema,
      onFresh: onFresh ? ({ items: freshItems }) => onFresh(tagIdsFromPhotos(freshItems)) : undefined,
    })
    for (const tagId of tagIdsFromPhotos(items)) tagIds.add(tagId)
    if (items.length < MAX_LAUNDRY_PHOTOS_PER_PAGE) return tagIds
    page += 1
  }
}

export interface LaundryPhotoItemLink {
  itemId: string
  orderItemId: string
}

function itemLinksFromPhotos(photos: LaundryPhotoDto[]): LaundryPhotoItemLink[] {
  return photos.flatMap(photo => {
    const itemId = normalizeGarmentTagId(photo.itemId)
    return itemId !== null && photo.orderItemId && !photo.deletedAt ? [{ itemId, orderItemId: photo.orderItemId }] : []
  })
}

export async function listLaundryPhotoItemLinks(orderId: string): Promise<LaundryPhotoItemLink[]> {
  const links: LaundryPhotoItemLink[] = []
  let page = 1
  while (true) {
    const { items } = await apiGetList<LaundryPhotoDto>(LAUNDRY_PHOTOS_ENDPOINT, {
      query: page === 1 ? { orderId } : { orderId, page },
      querySchema: laundryPhotoListQuerySchema,
    })
    links.push(...itemLinksFromPhotos(items))
    if (items.length < MAX_LAUNDRY_PHOTOS_PER_PAGE) return links
    page += 1
  }
}

export async function uploadLaundryPhoto(file: File): Promise<string> {
  return uploadToStorage(file)
}

export async function createLaundryPhoto(
  payload: CreateLaundryPhotoPayload,
): Promise<LaundryPhotoDto> {
  const result = await apiPost<LaundryPhotoDto>(LAUNDRY_PHOTOS_ENDPOINT, {
    data: payload,
    requestSchema: laundryPhotoCreateSchema,
  })
  invalidate(LAUNDRY_PHOTOS_ENDPOINT)
  return result
}

export async function reassignLaundryPhoto(
  encodedPhotoId: string,
  payload: ReassignLaundryPhotoPayload,
): Promise<LaundryPhotoDto> {
  const result = await apiPatch<LaundryPhotoDto>(`${LAUNDRY_PHOTOS_ENDPOINT}/${encodedPhotoId}`, {
    data: payload,
    requestSchema: laundryPhotoUpdateSchema,
  })
  invalidate(LAUNDRY_PHOTOS_ENDPOINT)
  return result
}

export async function reassignLaundryPhotos(
  payload: LaundryPhotoReassignPayload,
): Promise<LaundryPhotoReassignResponse> {
  const result = await apiPost<LaundryPhotoReassignResponse>(`${LAUNDRY_PHOTOS_ENDPOINT}/reassign`, {
    data: payload,
    requestSchema: laundryPhotoReassignSchema,
  })
  invalidate(LAUNDRY_PHOTOS_ENDPOINT)
  return result
}
