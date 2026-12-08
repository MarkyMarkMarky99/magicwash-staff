import assert from 'node:assert/strict'
import type { VercelRequest } from '@vercel/node'
import { routeRegistry } from '../../../../../server/api/route-registry.js'
import { createOrderIntakeRoutes } from '../../../../../server/modules/order-intakes/order-intake.module.js'
import { ApiError } from '../../../../../server/shared/http/api-error.js'
import { ApiGateway } from '../../../../../server/shared/http/api-gateway.js'
import { another, approveBody, createBody, garment, intakeFixture } from './order-intake.fixture.js'

assert.deepEqual(Object.keys((await routeRegistry['order-intakes']()).itemActions!), ['garments', 'approve', 'cancel'])
const { service, writes, orders, photos } = intakeFixture()
let allowed = true
const routes = createOrderIntakeRoutes(service, async write => write())
const gateway = new ApiGateway({ 'order-intakes': async () => routes }, async () => {
  if (!allowed) throw ApiError.unauthorized()
  return { staffId: 'session-staff', email: 'staff@example.test', name: 'Staff', role: 'intake', departments: [] }
})

const request = (method: string, path = '', body?: unknown) => gateway.handleRequest({
  url: '/api/order-intakes' + path, method, body, headers: { host: 'example.test' }, query: {},
} as VercelRequest)
const responseData = (result: Awaited<ReturnType<typeof request>>) => {
  assert.ok(result.body && typeof result.body === 'object' && 'data' in result.body)
  return result.body.data as Record<string, string>
}

const actions = [
  ['POST', '/x/garments', garment], ['DELETE', '/x/garments/p', undefined],
  ['POST', '/x/approve', approveBody], ['POST', '/x/cancel', {}],
] as const
allowed = false
for (const [method, path, body] of [['POST', '', createBody] as const, ...actions]) {
  assert.equal((await request(method, path, body)).status, 401, path)
}
assert.deepEqual(writes, [])
allowed = true

assert.equal((await request('GET')).status, 403)
assert.equal((await request('POST', '/x/no-action', {})).status, 404)
assert.equal((await request('POST', '/x/approve/extra', {})).status, 404)
assert.equal((await request('DELETE', '/x/garments')).status, 403)
assert.equal((await request('POST', '', { ...createBody, createdBy: 'fake' })).status, 422)
assert.equal((await request('POST', '', { ...createBody, garment: { ...garment, tag: '123' } })).status, 422)
assert.equal((await request('POST', '', { ...createBody, receivedDate: '2026-02-30' })).status, 422)
assert.equal((await request('POST', '', { ...createBody, garment: { ...garment, imageUrl: garment.imageUrl.replace('example.', 'another.') } })).status, 400)
for (const [method, path, body] of actions) assert.equal((await request(method, path, body)).status, 404, path)
assert.deepEqual(writes, [])

const started = await request('POST', '', createBody)
assert.equal(started.status, 201)
const { orderId, photoId } = responseData(started)
assert.equal(orders[0]?.status, 'PENDING')
assert.equal(photos[0]?.created_by, 'session-staff')
assert.deepEqual(writes, ['start', 'photo'])
const path = '/' + orderId
assert.equal((await request('POST', path + '/garments', { ...another, tag: 'MWG-00001234' })).status, 422)
assert.equal((await request('POST', path + '/garments', { ...another, imageUrl: 'http://example.test/photo' })).status, 400)
assert.equal((await request('POST', path + '/garments', garment)).status, 409)
assert.equal((await request('DELETE', path + '/garments/%20')).status, 422)
assert.equal((await request('DELETE', path + '/garments/foreign')).status, 404)
assert.equal((await request('POST', path + '/approve', { ...approveBody, images: [{ imageType: 'WEIGHT', imageUrl: garment.imageUrl }] })).status, 422)
assert.equal((await request('POST', path + '/approve', approveBody)).status, 400)
assert.equal((await request('POST', path + '/cancel', { updatedBy: 'fake' })).status, 422)
assert.deepEqual(writes, ['start', 'photo'])
const removed = await request('DELETE', path + '/garments/' + photoId)
assert.equal(removed.status, 200)
assert.deepEqual(responseData(removed), { photoId })
assert.equal(photos[0]?.deleted_at, '2026-12-02 09:03:04')
assert.equal(photos[0]?.deleted_by, 'session-staff')
assert.equal((await request('DELETE', path + '/garments/' + photoId)).status, 200)
assert.equal((await request('POST', path + '/garments', garment)).status, 201)
assert.equal((await request('POST', path + '/garments', another)).status, 201)

const approved = await request('POST', path + '/approve', approveBody)
assert.equal(approved.status, 200)
assert.deepEqual(responseData(approved), { orderId, status: 'APPROVED', ticketsCreated: 4, failed: [] })
for (const [method, suffix, body] of actions) {
  assert.equal((await request(method, path + suffix.slice(2), body)).status, 409, suffix)
}
assert.deepEqual(writes.slice(-5), ['header', 'lines', 'link', 'images', 'approve'])

const second = responseData(await request('POST', '', createBody))
const cancelled = await request('POST', '/' + second.orderId + '/cancel', {})
assert.equal(cancelled.status, 200)
assert.deepEqual(responseData(cancelled), { orderId: second.orderId, status: 'CANCELLED' })
assert.equal(orders[1]?.updated_by, 'session-staff')
assert.equal(photos.find(photo => photo.id === second.photoId)?.deleted_at, undefined)
console.log('order-intake routes passed')
