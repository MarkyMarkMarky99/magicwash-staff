import assert from 'node:assert/strict'
import test from 'node:test'
import { createApp, effectScope, nextTick } from 'vue'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { useLaundryItemDetailOverlayRoute } from '@/features/laundry-items/composables/useLaundryItemDetailOverlayRoute'

async function navigate(router: Router, action: () => void) {
  const finished = new Promise<void>(resolve => {
    const remove = router.afterEach(() => { remove(); resolve() })
  })
  action()
  await finished
  await nextTick()
}

async function setup(path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/garments/:tagId', component: { render: () => null } }] })
  const app = createApp({ render: () => null })
  app.use(router)
  await router.push(path)
  const scope = effectScope()
  const routes = app.runWithContext(() => scope.run(() => ({ detail: useLaundryItemDetailOverlayRoute() }))!)
  return { router, scope, ...routes }
}

test('nested album and viewer Back restore their exact hosts', async () => {
  const { router, scope, detail } = await setup('/garments/AAAA0001?customer=c')
  await navigate(router, () => detail.open('album'))
  await navigate(router, () => detail.open('photo:one'))
  await navigate(router, () => detail.open('photo:two', true))
  await navigate(router, () => detail.close())
  assert.equal(router.currentRoute.value.query.garmentDetail, 'album')
  await navigate(router, () => detail.close())
  assert.deepEqual(router.currentRoute.value.query, { customer: 'c' })
  scope.stop()
})

test('refreshed album deep link closes with replace and preserves unrelated query state', async () => {
  const { router, scope, detail } = await setup('/garments/AAAA0001?garmentDetail=album&customer=c')
  await navigate(router, () => detail.close())
  assert.deepEqual(router.currentRoute.value.query, { customer: 'c' })
  scope.stop()
})

test('the camera is route-owned, keeps the order query, and Back closes it', async () => {
  const { router, scope, detail } = await setup('/garments/AAAA0001?order=ORD-1')
  await navigate(router, () => detail.open('camera:DEFECT'))
  assert.deepEqual(router.currentRoute.value.query, { order: 'ORD-1', garmentDetail: 'camera:DEFECT' })
  assert.equal(detail.value.value, 'camera:DEFECT')
  await navigate(router, () => detail.close())
  assert.deepEqual(router.currentRoute.value.query, { order: 'ORD-1' })
  assert.equal(detail.value.value, null)
  scope.stop()
})

test('refreshed camera deep link closes with replace and keeps the order query', async () => {
  const { router, scope, detail } = await setup('/garments/AAAA0001?order=ORD-1&garmentDetail=camera:BEFORE')
  await navigate(router, () => detail.close())
  assert.deepEqual(router.currentRoute.value.query, { order: 'ORD-1' })
  scope.stop()
})

test('standalone photo deep link closes to the garment and picker has its own Back entry', async () => {
  const { router, scope, detail } = await setup('/garments/AAAA0001?garmentDetail=photo:one')
  await navigate(router, () => detail.close())
  assert.equal(router.currentRoute.value.fullPath, '/garments/AAAA0001')
  await navigate(router, () => detail.open('type'))
  await navigate(router, () => detail.close())
  assert.equal(router.currentRoute.value.fullPath, '/garments/AAAA0001')
  scope.stop()
})
