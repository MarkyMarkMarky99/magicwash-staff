import type { z } from 'zod'
import type { activeOrderRowSchema } from '@contracts/active-orders/active-order-api.schema'
import { apiGet } from '@/shared/api/api-client'

export type ActiveOrderDto = z.infer<typeof activeOrderRowSchema>

export function getActiveOrders(): Promise<ActiveOrderDto[]> {
  return apiGet<ActiveOrderDto[]>('/api/active-orders', { deduplicate: false })
}
