import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { createPinia, setActivePinia } from 'pinia'
import type { ActiveOrderDto } from '@/data/active-orders/active-order.service'
import { useActiveOrderStore } from '@/data/active-orders/active-order.store'
import { readCache, writeCache } from '@/shared/api/response-cache'
import { cachePolicyFor } from '@/shared/config/cache'

const path = '/api/active-orders'
const originalFetch = globalThis.fetch
const requests: Array<{ path: string; resolve: (response: Response) => void }> = []
globalThis.fetch = input => new Promise(resolve => requests.push({ path: String(input), resolve }))

async function waitForRequests(count: number) {
  for (let i = 0; i < 200 && requests.length < count; i += 1) await setImmediate()
  assert.equal(requests.length, count)
  assert.ok(requests.every(request => request.path === path))
}

function respond(index: number, orders: ActiveOrderDto[] | null) {
  const response = orders === null
    ? Response.json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'sheet unavailable' } }, { status: 500 })
    : Response.json({ success: true, data: orders })
  requests[index]!.resolve(response)
}

const orders: ActiveOrderDto[] = [{
  orderId: 'current', customerId: 'c1', orderNumber: 'ORD-1', dueDate: null,
  serviceType: 'WSIR', quantity: 3, stage: 'WASHING', completedJobs: 1, totalJobs: 2, dryCleaning: false,
}]

setActivePinia(createPinia())
const store = useActiveOrderStore()
try {
  assert.equal(store.orders, null)
  assert.equal(store.loading, false)
  assert.equal(store.error, null)
  assert.deepEqual(cachePolicyFor(path), { cacheable: false, hours: 0, persist: false })
  writeCache(path, orders)
  assert.equal(readCache(path), null)

  const first = store.load()
  await waitForRequests(1)
  respond(0, null)
  await first
  assert.equal(store.orders, null)
  assert.equal(store.error, 'sheet unavailable')
  assert.equal(store.loading, false)

  const older = store.load()
  const newer = store.load()
  await waitForRequests(3)
  assert.equal(store.loading, true)
  assert.equal(store.error, 'sheet unavailable')
  respond(2, orders)
  await newer
  assert.deepEqual(store.orders, orders)
  assert.equal(store.error, null)
  assert.equal(store.loading, false)
  respond(1, [])
  await older
  assert.deepEqual(store.orders, orders, 'older success cannot replace the latest list')
  assert.equal(readCache(path), null)

  const olderFailure = store.load()
  const latestRefresh = store.load()
  await waitForRequests(5)
  respond(3, null)
  await olderFailure
  assert.equal(store.loading, true, 'older failure cannot end the latest load')
  assert.equal(store.error, null)
  respond(4, null)
  await latestRefresh
  assert.deepEqual(store.orders, orders)
  assert.equal(store.error, 'sheet unavailable')
  assert.equal(store.loading, false)

  const retry = store.load()
  assert.equal(store.error, 'sheet unavailable')
  await waitForRequests(6)
  respond(5, [])
  await retry
  assert.deepEqual(store.orders, [])
  assert.equal(store.error, null)

  const emptyRefresh = store.load()
  await waitForRequests(7)
  respond(6, null)
  await emptyRefresh
  assert.deepEqual(store.orders, [], 'refresh failure preserves a successful empty list')
  assert.equal(store.error, 'sheet unavailable')
  assert.equal(store.loading, false)
  console.log('active-orders store and cache dry test passed')
} finally {
  store.$dispose()
  globalThis.fetch = originalFetch
}
