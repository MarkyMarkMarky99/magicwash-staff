import assert from 'node:assert/strict'
import {
  approverOptions,
  customerTitle,
  linkDate,
  linkDateTime,
  linkedByLabel,
  platformBrand,
  platformLabel,
  verificationLabel,
} from '@/features/customers/utils/customer-link'

assert.equal(platformLabel('line'), 'LINE')
assert.equal(platformLabel('facebook_messenger'), 'Messenger')
assert.equal(platformBrand('facebook_messenger'), 'facebook')
assert.equal(verificationLabel('called_phone'), 'Called the number on file')
assert.equal(verificationLabel('legacy'), 'legacy')

assert.equal(linkDate('2027-01-02 20:15:30.123456+00'), '03 Jan 2027')
assert.equal(linkDate('2027-01-02 10:15:30+07'), '02 Jan 2027')
assert.equal(linkDateTime('2027-01-02T03:10:00.000Z'), '02 Jan 2027 10:10')
assert.equal(linkDate(''), '—')

assert.equal(linkedByLabel('customer-app', () => 'x'), 'customer registration')
assert.equal(linkedByLabel('S-1', (id) => `name of ${id}`), 'name of S-1')
assert.equal(customerTitle({ customerName: 'สมชาย', customerCode: 'A01' }), 'สมชาย (A01)')
assert.equal(customerTitle({ customerName: '', customerCode: '' }), 'Unnamed customer')

const staff = [
  { staffId: 'A', name: 'Admin', role: 'admin', active: true },
  { staffId: 'C', name: '', role: 'customer_service', active: true },
  { staffId: 'D', name: 'Driver', role: 'delivery', active: true },
  { staffId: 'E', name: 'Gone', role: 'customer_service', active: false },
  { staffId: 'F', name: 'Pending', role: null, active: true },
]
assert.deepEqual(approverOptions(staff).map((option) => option.value), ['A', 'C'])
assert.equal(approverOptions(staff)[1].label, 'C')

console.log('customer-link dry-test passed')
