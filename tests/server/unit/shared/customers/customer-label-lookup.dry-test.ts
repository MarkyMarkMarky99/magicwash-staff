import assert from 'node:assert/strict'
import { getCustomersRepository } from '../../../../../server/sheets/Customers/Customers.repository.js'
import { getCustomerLabelLookup, invalidateCustomerLabelCache } from '../../../../../server/shared/customers/customer-label-lookup.js'

process.env.CUSTOMERS_SPREADSHEET_ID = 'dry-customers'
const repository = getCustomersRepository()
const originalRead = repository.read
const originalNow = Date.now
const originalError = console.error
const missing = { customerName: null, customerIndex: null }
const row = (name: string) => ({ CustomerID: 'customer-1', CustomerName: name, CustomerIndex: 0 as unknown as string })
const label = (name: string) => ({ customerName: name, customerIndex: '0' })
let now = 0
let reads = 0
let nextRead = async () => [row('Old name')]
const errors: unknown[][] = []
Date.now = () => now
console.error = (...args) => { errors.push(args) }
repository.read = query => {
  reads += 1
  assert.deepEqual(query, { select: ['CustomerID', 'CustomerName', 'CustomerIndex'] })
  return nextRead()
}

try {
  let finish!: (rows: ReturnType<typeof row>[]) => void
  nextRead = () => new Promise(resolve => { finish = resolve })
  const first = getCustomerLabelLookup()
  assert.equal(getCustomerLabelLookup(), first)
  assert.equal(reads, 1)
  now = 10_000
  finish([row('Old name')])
  assert.deepEqual((await first)('customer-1'), label('Old name'))
  now = 69_999
  assert.deepEqual((await getCustomerLabelLookup())('new-customer'), missing)
  assert.deepEqual((await getCustomerLabelLookup())(null), missing)
  assert.equal(reads, 1, 'TTL starts after the read and misses reuse the cache')

  now = 70_000
  const failure = new Error('Customers offline')
  nextRead = async () => { throw failure }
  assert.deepEqual((await getCustomerLabelLookup())('customer-1'), missing)
  assert.equal(reads, 2)
  assert.deepEqual(errors, [['Unable to load customer display labels', failure]])
  nextRead = async () => [row('Renamed'), { ...row('Added'), CustomerID: 'new-customer' }]
  const retried = await getCustomerLabelLookup()
  assert.deepEqual(retried('customer-1'), label('Renamed'))
  assert.deepEqual(retried('new-customer'), label('Added'))
  assert.equal(reads, 3)

  invalidateCustomerLabelCache()
  nextRead = () => new Promise(resolve => { finish = resolve })
  const stale = getCustomerLabelLookup()
  invalidateCustomerLabelCache()
  nextRead = async () => [row('Current')]
  assert.deepEqual((await getCustomerLabelLookup())('customer-1'), label('Current'))
  finish([row('Stale')])
  await stale
  assert.deepEqual((await getCustomerLabelLookup())('customer-1'), label('Current'))
  assert.equal(reads, 5, 'a late invalidated read cannot replace the current cache')
} finally {
  invalidateCustomerLabelCache()
  repository.read = originalRead
  Date.now = originalNow
  console.error = originalError
}
