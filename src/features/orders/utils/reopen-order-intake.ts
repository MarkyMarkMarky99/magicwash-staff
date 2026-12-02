import { orderServiceTypeSchema } from '@contracts/order-items/order-item-api.schema'
import type { WorkOrderDetailDto } from '@/data/work-orders/work-order.service'
import type { OrderIntakeDraft } from '@/features/orders/utils/order-intake-draft'
import { normalizeSheetDate } from '@/shared/utils/sheet-date'

export function canContinueIntake(order: Pick<WorkOrderDetailDto, 'status' | 'items'>): boolean {
  return order.status === 'PENDING' && order.items.length === 0
}

export function restoreOrderIntake(
  draft: OrderIntakeDraft,
  order: WorkOrderDetailDto,
  photos: readonly { photoId: string, tag: string, imageUrl: string }[],
): void {
  if (order.status !== 'PENDING') throw new Error('This order is no longer pending')
  if (!canContinueIntake(order)) throw new Error('This order already has item lines. Open order detail to finish it.')
  const service = orderServiceTypeSchema.safeParse(order.serviceType)
  Object.assign(draft, {
    orderId: order.orderId,
    customerId: order.customerId,
    orderName: order.orderName ?? '',
    note: order.note ?? '',
    receivedDate: normalizeSheetDate(order.receivedDate) ?? draft.receivedDate,
    dueDate: normalizeSheetDate(order.dueDate) ?? draft.dueDate,
    serviceType: service.success ? service.data : draft.serviceType,
    garments: photos.map(({ photoId, tag, imageUrl }) => ({
      id: `saved-${photoId}`, photoId, tag, imageUrl, previewUrl: imageUrl,
      writeStatus: 'saved', itemId: null, typeSource: null, analysed: false,
    })),
  } satisfies Partial<OrderIntakeDraft>)
}
