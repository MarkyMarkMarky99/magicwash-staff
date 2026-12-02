import assert from 'node:assert/strict'
import test from 'node:test'
import { checkIntakeTag } from '@/features/orders/utils/order-intake-scan'

const none: ReadonlySet<string> = new Set()

test('accepts a tag with or without the MWG prefix and trims it', () => {
  assert.deepEqual(checkIntakeTag('AAAA0001', none), { tag: 'AAAA0001' })
  assert.deepEqual(checkIntakeTag('MWG-AAAA0001', none), { tag: 'AAAA0001' })
  assert.deepEqual(checkIntakeTag('mwg-AAAA0001', none), { tag: 'AAAA0001' })
  assert.deepEqual(checkIntakeTag(' AAAA0002 ', none), { tag: 'AAAA0002' })
})

test('refuses codes that are not garment tags without discarding the current tag', () => {
  const refusal = { warning: 'Tag ID must be 8 letters or digits', discard: false }
  assert.deepEqual(checkIntakeTag('MWS-STAFF', none), refusal)
  assert.deepEqual(checkIntakeTag('short', none), refusal)
})

test('refuses a tag already in this draft and discards the pending tag', () => {
  const draftTags = new Set(['AAAA0001'])
  const refusal = { warning: 'Already in this order', discard: true }
  assert.deepEqual(checkIntakeTag('AAAA0001', draftTags), refusal)
  assert.deepEqual(checkIntakeTag('MWG-AAAA0001', draftTags), refusal)
  assert.deepEqual(checkIntakeTag('AAAA0002', draftTags), { tag: 'AAAA0002' })
})
