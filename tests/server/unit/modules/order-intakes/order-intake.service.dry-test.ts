import assert from 'node:assert/strict'
import { ApiError } from '../../../../../server/shared/http/api-error.js'
import { another, approveBody, createBody, garment, intakeFixture } from './order-intake.fixture.js'

const staff = 'staff-1'
const fixture = intakeFixture()
const { orderId, photoId } = await fixture.service.create(createBody, staff)
assert.deepEqual(fixture.orders[0], {
  id: orderId, customer_id: createBody.customerId, received_date: createBody.receivedDate, due_date: createBody.dueDate,
  service_type: 'WSIR', status: 'PENDING', quantity: null, note: createBody.note,
  created_by: staff, order_name: null, order_description: null,
})
assert.deepEqual(fixture.photos[0], {
  id: photoId, order_id: orderId, orderitem_id: null, item_id: garment.tag, image_url: garment.imageUrl, created_by: staff,
})
const later = await fixture.service.addGarment(orderId, another, staff)
assert.notEqual(later.photoId, photoId)
for (const items of [
  [],
  [{ itemId: 'shirt', tags: [] }],
  [{ itemId: 'shirt', tags: [] }, { itemId: 'shirt', tags: [garment.tag, another.tag] }],
  [{ itemId: 'shirt', tags: [garment.tag] }],
  [{ itemId: 'shirt', tags: [garment.tag, garment.tag] }],
  [{ itemId: 'shirt', tags: [garment.tag] }, { itemId: 'shirt', tags: [garment.tag] }],
  [{ itemId: 'shirt', tags: [garment.tag, 'AAaa5555'] }],
  [{ itemId: 'shirt', tags: [garment.tag, another.tag, 'AAaa5555'] }],
  [{ itemId: 'inactive', tags: [garment.tag, another.tag] }],
]) {
  await assert.rejects(() => fixture.service.approve(orderId, { ...approveBody, items }, staff),
    (error: unknown) => error instanceof ApiError && error.status === 400)
}
assert.deepEqual(fixture.writes, ['start', 'photo', 'photo'])

const result = await fixture.service.approve(orderId, approveBody, staff)
assert.deepEqual(result, { orderId, status: 'APPROVED', ticketsCreated: 4, failed: [] })
assert.equal(fixture.orders[0]?.quantity, 2)
assert.equal(fixture.orders[0]?.order_name, 'Walk-in')
assert.equal(fixture.orders[0]?.updated_by, staff)
const lineId = fixture.lines[0]?.id
assert.deepEqual(fixture.lines, [{
  id: lineId, order_id: orderId, item_id: 'shirt', description: 'Shirt', quantity: 2, price: null,
  category: null, service_type: 'WSIR', special_instructions: null, created_by: staff,
}])
assert.ok(lineId)
assert.deepEqual(fixture.photos.map(photo => photo.orderitem_id), [lineId, lineId])
assert.deepEqual(fixture.images.map(image => [image.image_type, image.order_id, image.created_by]), [
  ['DOCUMENT', orderId, staff], ['BELONGING', orderId, staff],
])
assert.deepEqual(fixture.statusCalls, [{
  id: orderId, body: { status: 'APPROVED', updatedBy: staff },
  options: { approvalRows: { orderName: 'Walk-in', photos: fixture.photos, lines: fixture.lines } },
}])

const partialStart = intakeFixture('photo')
await assert.rejects(() => partialStart.service.create(createBody, staff), (error: unknown) =>
  error instanceof ApiError && error.status === 500 && (error.details as { orderId: string }).orderId === partialStart.orders[0]?.id)
assert.equal(partialStart.orders[0]?.status, 'PENDING')

for (const [stage, status, ticketsCreated, failed] of [
  ['header', 'PENDING', 0, ['OrderForm']],
  ['lines', 'PENDING', 0, ['OrderItemForms', 'LaundryPhotos']],
  ['link', 'PENDING', 0, ['LaundryPhotos']],
  ['images', 'APPROVED', 4, ['OrderImages']],
  ['approve', 'PENDING', 0, ['OrderForm status']],
  ['read after status', 'APPROVED', 0, ['JobTickets']],
  ['tickets', 'APPROVED', 0, ['JobTickets']],
  ['scores', 'APPROVED', 4, ['WorkTransactions']],
] as const) {
  const fixture = intakeFixture(stage)
  const { orderId } = await fixture.service.create(createBody, staff)
  await fixture.service.addGarment(orderId, another, staff)
  assert.deepEqual(await fixture.service.approve(orderId, approveBody, staff), { orderId, status, ticketsCreated, failed })
  if (stage === 'link') {
    assert.deepEqual(fixture.writes.slice(-3), ['header', 'lines', 'link'])
    await assert.rejects(() => fixture.service.approve(orderId, approveBody, staff), (error: unknown) => error instanceof ApiError && error.status === 409)
    assert.equal(fixture.lines.length, 1)
  }
}
console.log('order-intake persistence and partial failures passed')
