import assert from 'node:assert/strict'
import test from 'node:test'
import { createApp, effectScope, nextTick } from 'vue'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { parseOrderIntakeOverlay, serializeOrderIntakeOverlay, useOrderIntakeOverlayRoute, type OrderIntakeOverlay } from '@/features/orders/composables/useOrderIntakeOverlayRoute'

const overlays: OrderIntakeOverlay[] = [
  { kind: 'garments' },
  { kind: 'document' },
  { kind: 'belonging' },
  { kind: 'photos' },
  { kind: 'view', id: 'intake-3' },
  { kind: 'row', key: 'ITM-0007' },
  { kind: 'row', key: 'uncategorized' },
  { kind: 'pick', tag: 'AAAA0001' },
]

test('every overlay survives a round trip through the query value', () => {
  for (const overlay of overlays) assert.deepEqual(parseOrderIntakeOverlay(serializeOrderIntakeOverlay(overlay)), overlay)
})

test('unknown or empty values are not overlays', () => {
  for (const raw of [undefined, null, '', 'nope', 'row:', 'pick:', 'defect:AAAA0001', 'weight', 'view:', 'item:', 'item:AAAA0001']) assert.equal(parseOrderIntakeOverlay(raw), null)
})

test('the first value of a repeated query key is used', () => {
  assert.deepEqual(parseOrderIntakeOverlay(['row:uncategorized', 'photos']), { kind: 'row', key: 'uncategorized' })
})

async function navigate(router: Router, action: () => void) {
  const finished = new Promise<void>(resolve => {
    const remove = router.afterEach(() => { remove(); resolve() })
  })
  action()
  await finished
  await nextTick()
}

test('the type picker opened from a row sheet has its own Back entry that returns to the row', async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/intake', component: { render: () => null } }] })
  const app = createApp({ render: () => null })
  app.use(router)
  await router.push('/intake')
  const scope = effectScope()
  const intake = app.runWithContext(() => scope.run(() => useOrderIntakeOverlayRoute())!)
  await navigate(router, () => intake.open({ kind: 'row', key: 'uncategorized' }))
  await navigate(router, () => intake.open({ kind: 'pick', tag: 'AAAA0001' }))
  assert.deepEqual(intake.overlay.value, { kind: 'pick', tag: 'AAAA0001' })
  await navigate(router, () => intake.close())
  assert.deepEqual(intake.overlay.value, { kind: 'row', key: 'uncategorized' })
  await navigate(router, () => intake.close())
  assert.equal(router.currentRoute.value.fullPath, '/intake')
  scope.stop()
})
