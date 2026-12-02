import assert from 'node:assert/strict'
import { effectScope, nextTick, ref, watch } from 'vue'
import { classifyIntakePhotos } from '@shared/ai-gateway/tasks/classify-intake-photos'
import { orderRoutes } from '@/features/orders/routes'
import { useOrderIntakeAi } from '@/features/orders/composables/useOrderIntakeAi'
import { useOrderIntakeDraft } from '@/features/orders/composables/useOrderIntakeDraft'
import { useOrderIntakeWrites } from '@/features/orders/composables/useOrderIntakeWrites'
import { canContinueIntake, restoreOrderIntake } from '@/features/orders/utils/reopen-order-intake'
import { garment } from '../utils/order-intake.fixtures'

const scope = effectScope()
const { draft } = scope.run(() => useOrderIntakeDraft(() => 'customer-old'))!
const imageUrl = 'https://firebasestorage.googleapis.com/v0/b/example.firebasestorage.app/o/garment.jpg?alt=media'
const first = garment('AAAA0001')
const second = garment('AAAA0002')
const third = garment('AAAA0003')
const requests: string[] = []
const creating = Promise.withResolvers<{ orderId: string, photoId: string }>()
const writes = useOrderIntakeWrites(draft, {
  start: ({ tag }) => { requests.push(`start ${tag}`); return creating.promise },
  async add(id, { tag }) { requests.push(`add ${id} ${tag}`); return { photoId: `photo-${tag}` } },
  async remove(id, photoId) { requests.push(`remove ${id} ${photoId}`) },
  async cancel(id) { requests.push(`cancel ${id}`) },
})
const firstSave = writes.save(first, imageUrl)
const secondSave = writes.save(second, imageUrl)
const thirdSave = writes.save(third, imageUrl)
await nextTick()
assert.equal(writes.saving.value, true)
assert.deepEqual(requests, ['start AAAA0001'])
const cancel = writes.cancel(() => requests.push('leave'))
assert.equal(writes.cancelling.value, true)
creating.resolve({ orderId: 'order-1', photoId: 'photo-1' })
await Promise.all([firstSave, secondSave, thirdSave, cancel])
assert.deepEqual(requests, ['start AAAA0001', 'add order-1 AAAA0002', 'add order-1 AAAA0003', 'cancel order-1', 'leave'])
assert.equal(first.photoId, 'photo-1')
assert.equal(second.photoId, 'photo-AAAA0002')
assert.equal(third.writeStatus, 'saved')
assert.equal(writes.saving.value, false)
let removed = false
await writes.remove(second, () => { removed = true })
assert.equal(requests.at(-1), 'remove order-1 photo-AAAA0002')
assert.equal(removed, true)

draft.orderId = null
await writes.cancel(() => requests.push('leave unsaved'))
assert.equal(requests.filter(request => request.startsWith('cancel')).length, 1)
assert.equal(requests.at(-1), 'leave unsaved')

const calls: string[] = []
const recovery = useOrderIntakeWrites(draft, {
  async start(_, onStarted) { onStarted('recoverable'); throw new Error('First photo could not be confirmed') },
  async add(id, { tag }) { calls.push(`${id}:${tag}`); return { photoId: tag } },
  async remove() {},
  async cancel() { throw new Error('Cancellation failed') },
})
const lost = garment('BBBB0001')
const afterLost = garment('BBBB0002')
await Promise.all([recovery.save(lost, imageUrl), recovery.save(afterLost, imageUrl)])
assert.equal(lost.writeStatus, 'failed')
assert.deepEqual(calls, ['recoverable:BBBB0002'])
await recovery.save(lost, imageUrl, true)
assert.deepEqual(calls, ['recoverable:BBBB0002', 'recoverable:BBBB0001'])
await recovery.cancel(() => assert.fail('do not leave when cancellation fails'))
assert.equal(recovery.notice.value, 'Cancellation failed')

draft.orderId = null
let startAttempts = 0
const failedStart = useOrderIntakeWrites(draft, {
  async start() { startAttempts += 1; throw new Error('Request interrupted') },
  async add() { assert.fail('no order was confirmed') },
  async remove() {},
  async cancel() {},
})
await Promise.all([failedStart.save(garment('CCCC0001'), imageUrl), failedStart.save(garment('CCCC0002'), imageUrl)])
assert.equal(startAttempts, 1)

const order = {
  orderId: 'order-2', customerId: 'customer-new', status: 'PENDING', orderNumber: null, invoiceNumber: null,
  receivedDate: 'Date(2026,11,2)', dueDate: '2026-12-04', serviceType: 'IRON', quantity: null,
  orderName: 'Walk-in', note: 'note', createdAt: null, createdBy: null,
  orderDescription: null, formImage: null, hangersImage: null, bagsImage: null, items: [],
}
assert.equal(orderRoutes.find(route => route.name === 'order-continue-intake')?.path, '/orders/:orderId/intake')
assert.equal(canContinueIntake(order), true)
assert.equal(canContinueIntake({ ...order, status: 'CANCELLED' }), false)
assert.equal(canContinueIntake({ ...order, items: [{} as never] }), false)
assert.throws(() => restoreOrderIntake(draft, { ...order, status: 'APPROVED' }, []), /no longer pending/)
restoreOrderIntake(draft, order, [
  { photoId: 'photo-a', tag: first.tag, imageUrl },
  { photoId: 'photo-b', tag: second.tag, imageUrl },
  { photoId: 'photo-c', tag: third.tag, imageUrl },
])
assert.equal(draft.orderId, 'order-2')
assert.equal(draft.customerId, 'customer-new')
assert.equal(draft.receivedDate, '2026-12-02')
assert.equal(draft.dueDate, '2026-12-04')
assert.equal(draft.serviceType, 'IRON')
assert.equal(draft.orderName, 'Walk-in')
assert.deepEqual(draft.garments.map(g => [g.itemId, g.analysed, g.writeStatus]), Array.from({ length: 3 }, () => [null, false, 'saved']))

const pollResponse = Promise.withResolvers<Response>()
const polling = Promise.withResolvers<void>()
const gatewayCalls: Array<{ url: string, method?: string }> = []
const photosSaved = ref(false)
let polls = 0
const ai = scope.run(() => useOrderIntakeAi(() => draft.garments, {}, () => photosSaved.value, (garments, signal) => classifyIntakePhotos({
  input: { garments: [...garments] }, projectId: 'example', baseUrl: 'https://ai.example.test', signal,
  getToken: async () => 'firebase-token', firstPollMs: 1, pollIntervalMs: 1, maxRunMs: 1000,
  fetchImpl: async (url, init) => {
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer firebase-token')
    gatewayCalls.push({ url: String(url), method: init?.method })
    if (init?.method === 'POST') {
      assert.deepEqual(JSON.parse(String(init.body)), {
        input: { garments: [first.tag, second.tag, third.tag].map(tag => ({ tag, imageUrl })) },
      })
      return Response.json({ runId: 'run/1' }, { status: 202 })
    }
    if (++polls === 1) return Response.json({ status: 'running' })
    polling.resolve()
    return pollResponse.promise
  },
})))!
await nextTick()
assert.equal(gatewayCalls.length, 0, 'reopening waits for staff to request analysis')
ai.request(true)
await nextTick()
assert.equal(gatewayCalls.length, 0, 'AI waits for garment writes')
photosSaved.value = true
await polling.promise
assert.equal(ai.running.value, true)
const merged = Promise.withResolvers<void>()
const stop = watch(ai.running, running => { if (!running) merged.resolve() })
draft.garments[0]!.itemId = 'staff-shirt'
draft.garments[0]!.typeSource = 'staff'
pollResponse.resolve(Response.json({
  status: 'done',
  results: [{ tag: first.tag, itemId: 'ai-dress' }, { tag: second.tag, itemId: 'ai-pants' }, { tag: 'unknown', itemId: 'other' }],
}))
await merged.promise
stop()
assert.deepEqual(gatewayCalls, [
  { url: 'https://ai.example.test/tasks/classify-intake-photos', method: 'POST' },
  { url: 'https://ai.example.test/tasks/runs/run%2F1', method: 'GET' },
  { url: 'https://ai.example.test/tasks/runs/run%2F1', method: 'GET' },
])
assert.deepEqual(draft.garments.map(g => [g.itemId, g.typeSource, g.analysed]), [
  ['staff-shirt', 'staff', true], ['ai-pants', 'ai', true], [null, null, true],
])

const timedOut = classifyIntakePhotos({
  input: { garments: [{ tag: first.tag, imageUrl }] }, projectId: 'example', baseUrl: 'https://ai.example.test',
  getToken: async () => 'firebase-token', firstPollMs: 1, pollIntervalMs: 1, maxRunMs: 20,
  fetchImpl: async (_, init) => init?.method === 'POST'
    ? Response.json({ runId: 'slow' }, { status: 202 }) : Response.json({ status: 'running' }),
})
await assert.rejects(timedOut, { code: 'CLIENT_TIMEOUT' })

scope.stop()
console.log('intake queue, cancellation, reopen and AI poll merge passed')
