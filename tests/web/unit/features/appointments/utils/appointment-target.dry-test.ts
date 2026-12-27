import assert from 'node:assert/strict'
import { appointmentTarget } from '../../../../../../src/features/appointments/utils/appointment-target'

const all = () => true
const customer = { name: 'customer-detail', params: { customerId: 'c1' } }
const order = { name: 'order-detail', params: { orderId: 'o1' } }

assert.deepEqual(appointmentTarget({ customerId: 'c1', deliveryOrderIds: ['o1'] }, all), order)
assert.deepEqual(appointmentTarget({ customerId: 'c1', deliveryOrderIds: [] }, all), customer)
assert.deepEqual(appointmentTarget({ customerId: 'c1', deliveryOrderIds: ['o1', 'o2'] }, all), customer)
assert.deepEqual(appointmentTarget({ customerId: 'c1', deliveryOrderIds: ['o1'] }, (_m, path) => path.startsWith('/customers/')), customer)
assert.equal(appointmentTarget({ customerId: 'c1', deliveryOrderIds: ['o1'] }, () => false), null)

console.log('appointment target dry tests passed')
