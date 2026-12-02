import type { z } from 'zod'
import {
  orderIntakeApproveSchema, orderIntakeCreateSchema, orderIntakeEmptyBodySchema, orderIntakeGarmentSchema,
  orderIntakeCreateResponseSchema,
  type orderIntakeApproveResponseSchema, type orderIntakeCancelResponseSchema, type orderIntakePhotoResponseSchema,
} from '@contracts/order-intakes/order-intake-api.schema'
import { ApiError, apiDelete, apiPost } from '@/shared/api/api-client'
import { invalidate } from '@/shared/api/response-cache'

const ENDPOINT = '/api/order-intakes'
const startedOrderSchema = orderIntakeCreateResponseSchema.pick({ orderId: true })

export type IntakeStart = z.input<typeof orderIntakeCreateSchema>
export type IntakeGarment = z.input<typeof orderIntakeGarmentSchema>
export type IntakeApproval = z.input<typeof orderIntakeApproveSchema>
type StartResult = z.infer<typeof orderIntakeCreateResponseSchema>
type PhotoResult = z.infer<typeof orderIntakePhotoResponseSchema>
type ApprovalResult = z.infer<typeof orderIntakeApproveResponseSchema>
type CancelResult = z.infer<typeof orderIntakeCancelResponseSchema>

function orderPath(orderId: string): string {
  return `${ENDPOINT}/${encodeURIComponent(orderId)}`
}

function invalidateOrders(): void {
  invalidate('/api/work-orders')
  invalidate('/api/order-reports')
}

export async function startOrderIntake(data: IntakeStart, onOrderStarted: (orderId: string) => void): Promise<StartResult> {
  try {
    const result = await apiPost<StartResult>(ENDPOINT, { data, requestSchema: orderIntakeCreateSchema })
    invalidate('/api/laundry-photos')
    return result
  } catch (error) {
    const started = startedOrderSchema.safeParse(error instanceof ApiError ? error.details : undefined)
    if (started.success) onOrderStarted(started.data.orderId)
    throw error
  } finally {
    invalidateOrders()
  }
}

export async function addIntakeGarment(orderId: string, data: IntakeGarment): Promise<PhotoResult> {
  const result = await apiPost<PhotoResult>(`${orderPath(orderId)}/garments`, { data, requestSchema: orderIntakeGarmentSchema })
  invalidate('/api/laundry-photos')
  return result
}

export async function removeIntakeGarment(orderId: string, photoId: string): Promise<PhotoResult> {
  const result = await apiDelete<PhotoResult>(`${orderPath(orderId)}/garments/${encodeURIComponent(photoId)}`)
  invalidate('/api/laundry-photos')
  return result
}

export async function approveOrderIntake(orderId: string, data: IntakeApproval): Promise<ApprovalResult> {
  const result = await apiPost<ApprovalResult>(`${orderPath(orderId)}/approve`, { data, requestSchema: orderIntakeApproveSchema })
  invalidateOrders()
  for (const resource of ['order-items', 'laundry-photos', 'order-images', 'job-tickets', 'work-transactions']) {
    invalidate(`/api/${resource}`)
  }
  return result
}

export async function cancelOrderIntake(orderId: string): Promise<CancelResult> {
  const result = await apiPost<CancelResult>(`${orderPath(orderId)}/cancel`, { data: {}, requestSchema: orderIntakeEmptyBodySchema })
  invalidateOrders()
  return result
}
