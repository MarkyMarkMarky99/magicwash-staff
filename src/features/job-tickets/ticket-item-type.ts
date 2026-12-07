import type { ItemDto } from '@/data/items/items.service'
import type { JobTicketDto } from '@/data/job-tickets/job-ticket.service'

export type CatalogItem = Pick<ItemDto, 'id' | 'itemType' | 'displayNameTh'>
export type TicketTypeSource = Pick<JobTicketDto, 'itemId' | 'scope'>
export interface TypeChip { key: string; label: string; count: number }

export const ALL_TYPES = 'all'
export const UNKNOWN_TYPE = 'unknown'

export function indexItems(items: readonly CatalogItem[]): ReadonlyMap<string, CatalogItem> {
  return new Map(items.map(item => [item.id, item]))
}

function catalogItem(ticket: TicketTypeSource, items: ReadonlyMap<string, CatalogItem>): CatalogItem | null {
  return ticket.scope === 'ITEM' && ticket.itemId ? items.get(ticket.itemId) ?? null : null
}

export function ticketItemLabel(ticket: TicketTypeSource, items: ReadonlyMap<string, CatalogItem>): string | null {
  return catalogItem(ticket, items)?.displayNameTh.trim() || null
}

export function ticketTypeKey(ticket: TicketTypeSource, items: ReadonlyMap<string, CatalogItem>): string {
  return catalogItem(ticket, items)?.itemType.trim() || UNKNOWN_TYPE
}

export function buildTypeChips(tickets: readonly TicketTypeSource[], items: ReadonlyMap<string, CatalogItem>): TypeChip[] {
  const counts = new Map<string, number>()
  for (const ticket of tickets) {
    const key = ticketTypeKey(ticket, items)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const unknown = counts.get(UNKNOWN_TYPE) ?? 0
  counts.delete(UNKNOWN_TYPE)
  const chips = [...counts].map(([key, count]) => ({ key, label: key, count }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label))
  return [
    { key: ALL_TYPES, label: 'All', count: tickets.length },
    ...chips,
    ...(unknown > 0 ? [{ key: UNKNOWN_TYPE, label: 'Unknown', count: unknown }] : []),
  ]
}

export function readTypeFilter(value: unknown, chips: readonly TypeChip[]): string {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' && raw !== ALL_TYPES && chips.some(chip => chip.key === raw) ? raw : ALL_TYPES
}

export function filterByType<T extends TicketTypeSource>(tickets: readonly T[], type: string, items: ReadonlyMap<string, CatalogItem>): T[] {
  return type === ALL_TYPES ? [...tickets] : tickets.filter(ticket => ticketTypeKey(ticket, items) === type)
}
