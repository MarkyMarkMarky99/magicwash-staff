import assert from 'node:assert/strict'
import type { ActiveOrderDto } from '@/data/active-orders/active-order.service'
import {
  ACTIVE_ORDER_TABS, countByTab, dueBadge, emptyListText, filterByKeyword, filterByTab,
  parseActiveOrderTab, progressFigure, STAGE_PRESENTATION,
} from '@/features/active-orders/active-order-view'

const order = (orderId: string, stage: ActiveOrderDto['stage'], extra: Partial<ActiveOrderDto> = {}): ActiveOrderDto => ({
  orderId, stage, orderNumber: null, customerId: '', dueDate: null, serviceType: null, quantity: null,
  completedJobs: 0, totalJobs: 0, dryCleaning: false, ...extra,
})

assert.deepEqual(ACTIVE_ORDER_TABS.map((tab) => tab.label), ['All', 'Washing', 'Ironing', 'Folding', 'Packaging', 'Ready'])
assert.equal(parseActiveOrderTab('washing'), 'washing')
assert.equal(parseActiveOrderTab(['ready', 'ironing']), 'ready')
for (const value of [undefined, null, '', 'unknown', 'WASHING']) assert.equal(parseActiveOrderTab(value), 'all')

const orders = [
  order('1', 'BEFORE_APPROVE', { orderNumber: 'MW-100', customerId: 'C1' }),
  order('2', 'NO_JOBS'),
  order('3', 'WASHING', { customerId: 'C2' }),
  order('4', 'IRONING'),
  order('5', 'PACKAGING', { customerId: 'C1' }),
  order('6', 'READY', { orderNumber: 'MW-200' }),
  order('7', 'FOLDING'),
]
const ids = (list: ActiveOrderDto[]) => list.map((entry) => entry.orderId)

assert.deepEqual(ids(filterByTab(orders, 'all')), ['1', '2', '3', '4', '5', '6', '7'])
assert.deepEqual(ids(filterByTab(orders, 'washing')), ['3'])
assert.deepEqual(ids(filterByTab(orders, 'ironing')), ['4'])
assert.deepEqual(ids(filterByTab(orders, 'folding')), ['7'])
assert.deepEqual(ids(filterByTab(orders, 'packaging')), ['5'])
assert.deepEqual(ids(filterByTab(orders, 'ready')), ['6'])

const customers = new Map([
  ['C1', { customerName: 'สมชาย', customerIndex: 'A12', phone: '081-234-5678' }],
  ['C2', { customerName: 'Jane', address: 'Thonglor' }],
])
assert.deepEqual(ids(filterByKeyword(orders, '  ', customers)), ids(orders))
assert.deepEqual(ids(filterByKeyword(orders, 'สมชาย', customers)), ['1', '5'])
assert.deepEqual(ids(filterByKeyword(orders, 'a12', customers)), ['1', '5'])
assert.deepEqual(ids(filterByKeyword(orders, '0812345678', customers)), ['1', '5'])
assert.deepEqual(ids(filterByKeyword(orders, 'thonglor', customers)), ['3'])
assert.deepEqual(ids(filterByKeyword(orders, 'mw-200', customers)), ['6'])
assert.deepEqual(ids(filterByKeyword(orders, 'nothing', customers)), [])

assert.deepEqual(countByTab(orders), { all: 7, washing: 1, ironing: 1, folding: 1, packaging: 1, ready: 1 })
assert.deepEqual(countByTab(filterByKeyword(orders, 'สมชาย', customers)), { all: 2, washing: 0, ironing: 0, folding: 0, packaging: 1, ready: 0 })

assert.equal(emptyListText('all', ''), 'No active orders')
assert.equal(emptyListText('packaging', ''), 'No orders in Packaging')
assert.equal(emptyListText('ready', 'abc'), 'No orders match this search')

assert.deepEqual(Object.values(STAGE_PRESENTATION).map((stage) => stage.label),
  ['Before approve', 'No jobs yet', 'Washing', 'Ironing', 'Folding', 'Packaging', 'Ready'])

assert.deepEqual(progressFigure(order('1', 'WASHING', { completedJobs: 1, totalJobs: 4 })), { kind: 'jobs', text: '1/4', sizeClass: 'text-[22px]' })
assert.deepEqual(progressFigure(order('1', 'IRONING', { completedJobs: 12, totalJobs: 40 })), { kind: 'jobs', text: '12/40', sizeClass: 'text-[15px]' })
assert.deepEqual(progressFigure(order('1', 'PACKAGING', { completedJobs: 128, totalJobs: 240 })), { kind: 'jobs', text: '128/240', sizeClass: 'text-[11px]' })
assert.deepEqual(progressFigure(order('1', 'READY')), { kind: 'ready' })
assert.deepEqual(progressFigure(order('1', 'BEFORE_APPROVE')), { kind: 'none' })
assert.deepEqual(progressFigure(order('1', 'NO_JOBS')), { kind: 'none' })

assert.deepEqual(dueBadge('2026-12-26', '2026-12-27'), { label: 'Overdue', tone: 'danger' })
assert.deepEqual(dueBadge('2026-12-27', '2026-12-27'), { label: 'Today', tone: 'warning' })
assert.deepEqual(dueBadge('2027-01-01', '2026-12-31'), { label: 'Tomorrow', tone: 'info' })
assert.equal(dueBadge('2026-12-29', '2026-12-27'), null)
assert.equal(dueBadge(null, '2026-12-27'), null)

console.log('active order view dry test passed')
