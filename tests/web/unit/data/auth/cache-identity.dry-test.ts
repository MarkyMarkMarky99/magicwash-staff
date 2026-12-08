import assert from 'node:assert/strict'
import { applyCacheIdentity, resetCacheIdentityForTests } from '@/data/auth/cache-identity'

const stored = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    get length() { return stored.size },
    key: (index: number) => [...stored.keys()][index] ?? null,
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  },
})

const { readCache, writeCache } = await import('@/shared/api/response-cache')
const { readPersisted } = await import('@/shared/api/persistent-cache')

function seed(): void {
  writeCache('/api/customers', [{ customerId: 'C1' }])
  writeCache('/api/orders-unpersisted', ['memory only'])
}
const persisted = () => readPersisted('/api/customers') !== null

// First sign-in in this browser: nothing is known, so nothing cached survives.
seed()
assert.equal(applyCacheIdentity('S1', 'staff'), 'cleared')
assert.equal(readCache('/api/customers'), null)
assert.equal(persisted(), false)
assert.equal(stored.get('mw.cacheIdentity'), 'S1:staff')

// The same account again keeps its cache.
seed()
assert.equal(applyCacheIdentity('S1', 'staff'), 'same')
assert.notEqual(readCache('/api/customers'), null)
assert.equal(persisted(), true)

// A role change for the same StaffId drops everything, and the page must start over.
assert.equal(applyCacheIdentity('S1', 'intake'), 'switched')
assert.equal(readCache('/api/customers'), null)
assert.equal(readCache('/api/orders-unpersisted'), null)
assert.equal(persisted(), false)

// Another StaffId likewise.
seed()
assert.equal(applyCacheIdentity('S2', 'intake'), 'switched')
assert.equal(persisted(), false)

// A page reload after a switch: the stored identity is the new one, so the cache is kept.
resetCacheIdentityForTests()
seed()
assert.equal(applyCacheIdentity('S2', 'intake'), 'same')
assert.equal(persisted(), true)

// A reload as a different identity than the one that cached the data clears it, without a forced reload.
resetCacheIdentityForTests()
assert.equal(applyCacheIdentity('S3', 'delivery'), 'cleared')
assert.equal(persisted(), false)

// Cached data is stored under the bumped namespace version.
writeCache('/api/price-list', [{ id: 1 }])
assert.equal([...stored.keys()].some((key) => key.startsWith('mw-cache:3:/api/price-list')), true, 'persistent cache version is 3')
assert.equal([...stored.keys()].some((key) => key.startsWith('mw-cache:2:')), false)

console.log('cache identity dry test passed')
