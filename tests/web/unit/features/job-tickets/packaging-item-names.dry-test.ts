import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { computed, effectScope, ref, watch } from 'vue'
import { transpileModule, ScriptTarget } from 'typescript'
import { useItemsStore } from '@/data/items/items.store'
import { useJobTicketStore } from '@/data/job-tickets/job-ticket.store'
import { loadPackagingOrder } from '@/features/job-tickets/packaging-bag-source'
import * as packaging from '@/features/job-tickets/packaging-bags'
import { indexItems, ticketItemLabel } from '@/features/job-tickets/ticket-item-type'
import { invalidate } from '@/shared/api/response-cache'

const source = readFileSync(new URL('../../../../../src/features/job-tickets/composables/usePackagingBags.ts', import.meta.url), 'utf8')
const script = source.replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?\n/gm, '').replace('export function', 'function')
const code = transpileModule(script, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText
const noop = () => {}
const dependencies = {
  ...packaging, computed, ref, watch, useItemsStore, useJobTicketStore, loadPackagingOrder, indexItems, ticketItemLabel,
  onActivated: noop, onDeactivated: noop, onBeforeUnmount: noop,
  localStorage: { getItem: () => null },
}
const usePackagingBags = new Function(...Object.keys(dependencies), code + '\nreturn usePackagingBags;')(
  ...Object.values(dependencies),
) as typeof import('@/features/job-tickets/composables/usePackagingBags').usePackagingBags

const ticket = (tagId: string, itemId: string | null) => ({
  id: tagId, orderId: 'order-1', department: 'Packaging', scope: 'ITEM', laundryItemId: tagId, itemId, deletedAt: null,
})
const tickets = [ticket('tag-known', 'shirt'), ticket('tag-null', null), ticket('tag-unresolved', 'missing')]
const originalFetch = globalThis.fetch
for (const catalogFirst of [false, true]) {
  const pinia = createPinia()
  setActivePinia(pinia)
  invalidate()
  const scope = effectScope()
  const calls: string[] = []
  const releases = new Map<string, () => void>()
  const catalog = [
    { id: 'shirt', itemType: 'Clothing', displayNameTh: '\u0e40\u0e2a\u0e37\u0e49\u0e2d' },
    ...Array.from({ length: 999 }, (_, index) => ({ id: 'item-' + index, itemType: 'Clothing', displayNameTh: 'Other' })),
  ]
  const responses = new Map([
    ['/api/job-tickets', { data: tickets, perPage: 500 }],
    ['/api/items', { data: catalog, perPage: 1000 }],
    ['/api/bag-items', { data: [], perPage: 500 }],
  ])
  globalThis.fetch = (async input => {
    const url = new URL(String(input), 'http://localhost')
    calls.push(url.pathname)
    const response = responses.get(url.pathname)
    assert.ok(response, 'Unexpected endpoint ' + url.pathname)
    if (url.pathname !== '/api/bag-items') {
      assert.equal(url.searchParams.get('perPage'), String(response.perPage))
      await new Promise<void>(resolve => { releases.set(url.pathname, resolve) })
    }
    return Response.json({ success: true, data: response.data, meta: { pagination: { page: 1, perPage: response.perPage } } })
  }) as typeof fetch
  try {
    const items = useItemsStore()
    const jobs = useJobTicketStore()
    assert.equal(items.items.length, 0)
    assert.deepEqual(jobs.orderTickets('order-1'), [])
    const state = scope.run(() => usePackagingBags(() => 'order-1'))!
    const pending = state.load()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual([...calls].sort(), ['/api/bag-items', '/api/items', '/api/job-tickets'])
    assert.equal(state.nameOf('tag-known'), 'Item')
    const catalogLoaded = items.load()
    if (catalogFirst) {
      releases.get('/api/items')!()
      await catalogLoaded
      assert.equal(items.truncated, true)
      assert.equal(state.nameOf('tag-known'), 'Item')
      releases.get('/api/job-tickets')!()
      await pending
    } else {
      releases.get('/api/job-tickets')!()
      await pending
      assert.equal(state.order.value?.garments.length, 3)
      assert.equal(state.nameOf('tag-known'), 'Item')
      releases.get('/api/items')!()
      await catalogLoaded
    }
    assert.equal(state.order.value?.garments.length, 3)
    assert.equal(state.nameOf('tag-known'), catalog[0].displayNameTh)
    assert.equal(state.nameOf('tag-null'), 'Item')
    assert.equal(state.nameOf('tag-unresolved'), 'Item')
    assert.deepEqual([...calls].sort(), ['/api/bag-items', '/api/items', '/api/job-tickets'])
  } finally {
    scope.stop()
    disposePinia(pinia)
    globalThis.fetch = originalFetch
    invalidate()
  }
}
