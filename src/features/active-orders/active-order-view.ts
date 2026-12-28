import type { ActiveOrderDto } from '@/data/active-orders/active-order.service'
import { containsKeyword, matchesCustomerKeyword, type CustomerSearchFields } from '@shared/utils/customer-search'
import { sheetDateDaysBetween } from '@/shared/utils/sheet-date'

export type ActiveOrderTab = 'all' | 'washing' | 'ironing' | 'folding' | 'packaging' | 'ready'

export const ACTIVE_ORDER_TABS: readonly { key: ActiveOrderTab; label: string; stage: ActiveOrderDto['stage'] | null }[] = [
  { key: 'all', label: 'All', stage: null },
  { key: 'washing', label: 'Washing', stage: 'WASHING' },
  { key: 'ironing', label: 'Ironing', stage: 'IRONING' },
  { key: 'folding', label: 'Folding', stage: 'FOLDING' },
  { key: 'packaging', label: 'Packaging', stage: 'PACKAGING' },
  { key: 'ready', label: 'Ready', stage: 'READY' },
]

export const STAGE_PRESENTATION: Record<ActiveOrderDto['stage'], { label: string; tone: string }> = {
  BEFORE_APPROVE: { label: 'Before approve', tone: 'text-on-surface-variant' },
  NO_JOBS: { label: 'No jobs yet', tone: 'text-on-surface-variant' },
  WASHING: { label: 'Washing', tone: 'text-secondary' },
  IRONING: { label: 'Ironing', tone: 'text-warning' },
  FOLDING: { label: 'Folding', tone: 'text-info' },
  PACKAGING: { label: 'Packaging', tone: 'text-primary' },
  READY: { label: 'Ready', tone: 'text-success' },
}

export function parseActiveOrderTab(value: unknown): ActiveOrderTab {
  const first = Array.isArray(value) ? value[0] : value
  return ACTIVE_ORDER_TABS.find((tab) => tab.key === first)?.key ?? 'all'
}

export function filterByTab(orders: readonly ActiveOrderDto[], tab: ActiveOrderTab): ActiveOrderDto[] {
  const stage = ACTIVE_ORDER_TABS.find((entry) => entry.key === tab)?.stage
  return orders.filter((order) => !stage || order.stage === stage)
}

export function filterByKeyword(
  orders: readonly ActiveOrderDto[],
  keyword: string,
  customersById: ReadonlyMap<string, CustomerSearchFields>,
): ActiveOrderDto[] {
  if (keyword.trim() === '') return [...orders]
  return orders.filter((order) => {
    const customer = customersById.get(order.customerId)
    return (customer !== undefined && matchesCustomerKeyword(customer, keyword))
      || containsKeyword(order.orderNumber, keyword)
  })
}

export function countByTab(orders: readonly ActiveOrderDto[]): Record<ActiveOrderTab, number> {
  return Object.fromEntries(
    ACTIVE_ORDER_TABS.map((tab) => [tab.key, filterByTab(orders, tab.key).length]),
  ) as Record<ActiveOrderTab, number>
}

export function emptyListText(tab: ActiveOrderTab, keyword: string): string {
  if (keyword.trim() !== '') return 'No orders match this search'
  if (tab === 'all') return 'No active orders'
  return `No orders in ${ACTIVE_ORDER_TABS.find((entry) => entry.key === tab)?.label}`
}

export type ProgressFigure =
  | { kind: 'jobs'; text: string; sizeClass: string }
  | { kind: 'ready' }
  | { kind: 'none' }

export function progressFigure(order: Pick<ActiveOrderDto, 'stage' | 'completedJobs' | 'totalJobs'>): ProgressFigure {
  if (order.stage === 'READY') return { kind: 'ready' }
  if (order.stage === 'BEFORE_APPROVE' || order.stage === 'NO_JOBS') return { kind: 'none' }
  const text = `${order.completedJobs}/${order.totalJobs}`
  const sizeClass = text.length <= 3 ? 'text-[22px]' : text.length <= 5 ? 'text-[15px]' : 'text-[11px]'
  return { kind: 'jobs', text, sizeClass }
}

export function dueBadge(dueDate: string | null, today: string): { label: string; tone: 'danger' | 'warning' | 'info' } | null {
  const days = dueDate ? sheetDateDaysBetween(dueDate, today) : null
  if (days === null) return null
  if (days < 0) return { label: 'Overdue', tone: 'danger' }
  if (days === 0) return { label: 'Today', tone: 'warning' }
  return days === 1 ? { label: 'Tomorrow', tone: 'info' } : null
}
