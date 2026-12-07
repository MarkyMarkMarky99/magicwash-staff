import assert from 'node:assert/strict'
import type { JobTicketDto } from '@/data/job-tickets/job-ticket.service'
import { ALL_TYPES, UNKNOWN_TYPE, buildTypeChips, filterByType, indexItems, readTypeFilter, ticketItemLabel, ticketTypeKey } from '@/features/job-tickets/ticket-item-type'
import { groupDepartmentOrders, resolveScanTag } from '@/features/job-tickets/department-work'

function ticket(id: string, itemId: string | null, scope: JobTicketDto['scope'] = 'ITEM', orderId = 'order-1'): JobTicketDto {
  return {
    id, orderId, laundryItemId: id, scope, taskCode: 'WSH-STANDARD', department: 'Washing', stepNo: 1,
    customerId: 'customer-1', orderName: null, dueDate: null, specialInstructions: null, notes: null,
    status: 'Pending', startedAt: null, completedAt: null, scannedBy: null, photoEvidenceUrl: null,
    createdAt: null, createdBy: null, updatedAt: null, updatedBy: null, deletedAt: null, deletedBy: null,
    workMinutes: null, itemId,
  }
}

const catalog = indexItems([
  { id: 'i-shirt', itemType: 'T-Shirt', displayNameTh: 'เสื้อยืดแขนสั้น' },
  { id: 'i-shirt-long', itemType: 'T-Shirt', displayNameTh: 'เสื้อยืดแขนยาว' },
  { id: 'i-pants', itemType: 'Pants', displayNameTh: 'กางเกงขายาว' },
  { id: 'i-coat', itemType: 'Coat', displayNameTh: 'เสื้อโค้ท' },
])

assert.equal(ticketItemLabel(ticket('a', 'i-shirt'), catalog), 'เสื้อยืดแขนสั้น')
assert.equal(ticketItemLabel(ticket('a', null), catalog), null)
assert.equal(ticketItemLabel(ticket('a', 'missing'), catalog), null)
assert.equal(ticketItemLabel(ticket('a', 'i-shirt', 'ORDER'), catalog), null)
assert.equal(ticketTypeKey(ticket('a', 'i-pants'), catalog), 'Pants')
assert.equal(ticketTypeKey(ticket('a', 'missing'), catalog), UNKNOWN_TYPE)
assert.equal(ticketTypeKey(ticket('a', null), catalog), UNKNOWN_TYPE)

const tickets = [
  ticket('t1', 'i-shirt'), ticket('t2', 'i-shirt-long'), ticket('t3', 'i-shirt'),
  ticket('p1', 'i-pants'), ticket('c1', 'i-coat'), ticket('u1', null), ticket('u2', 'missing'),
]
const chips = buildTypeChips(tickets, catalog)
assert.deepEqual(chips.map(chip => [chip.key, chip.label, chip.count]), [
  [ALL_TYPES, 'All', 7], ['T-Shirt', 'T-Shirt', 3], ['Coat', 'Coat', 1], ['Pants', 'Pants', 1], [UNKNOWN_TYPE, 'Unknown', 2],
])
assert.deepEqual(buildTypeChips([ticket('x', 'i-pants')], catalog).map(chip => chip.key), [ALL_TYPES, 'Pants'])
assert.deepEqual(buildTypeChips([], catalog).map(chip => [chip.key, chip.count]), [[ALL_TYPES, 0]])

assert.equal(readTypeFilter('Pants', chips), 'Pants')
assert.equal(readTypeFilter(['Coat', 'Pants'], chips), 'Coat')
assert.equal(readTypeFilter(UNKNOWN_TYPE, chips), UNKNOWN_TYPE)
assert.equal(readTypeFilter(UNKNOWN_TYPE, chips.slice(0, 3)), ALL_TYPES)
assert.equal(readTypeFilter('Hat', chips), ALL_TYPES)
assert.equal(readTypeFilter(undefined, chips), ALL_TYPES)
assert.equal(readTypeFilter('', chips), ALL_TYPES)

assert.deepEqual(filterByType(tickets, ALL_TYPES, catalog).map(row => row.id), tickets.map(row => row.id))
assert.deepEqual(filterByType(tickets, 'T-Shirt', catalog).map(row => row.id), ['t1', 't2', 't3'])
assert.deepEqual(filterByType(tickets, UNKNOWN_TYPE, catalog).map(row => row.id), ['u1', 'u2'])
assert.deepEqual(filterByType(tickets, 'Hat', catalog), [])

const orderTickets = [ticket('t1', 'i-shirt', 'ITEM', 'order-1'), ticket('p1', 'i-pants', 'ITEM', 'order-1'), ticket('c1', 'i-coat', 'ITEM', 'order-2')]
const orders = groupDepartmentOrders(filterByType(orderTickets, 'Pants', catalog), new Map())
assert.deepEqual(orders.map(order => [order.orderId, order.tickets.map(row => row.id)]), [['order-1', ['p1']]])

// Scanning resolves against the unfiltered department tickets, so the type filter never hides a tag.
assert.equal(resolveScanTag('c1', orderTickets, 'Pending', [], 'Washing').message, 'Queued')

console.log('ticket-item-type.dry-test: OK')
