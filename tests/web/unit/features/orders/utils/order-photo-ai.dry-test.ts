import assert from 'node:assert/strict'
import test from 'node:test'
import type { GalleryPhoto } from '@/data/laundry-photos/laundry-photo.service'
import { photosToAnalyse, planPhotoAssignments } from '@/features/orders/utils/order-photo-ai'

const photo = (id: string, tag: string | null, orderItemId: string | null = null): GalleryPhoto => ({
  id, tag, orderItemId, imageUrl: `https://firebasestorage.googleapis.com/${id}.jpg`, notes: null,
})

test('only unassigned photos with a tag and a web URL are sent, one per tag', () => {
  const photos = [
    photo('p1', 'AAAA0001'),
    photo('p2', 'AAAA0002', 'line-1'),
    photo('p3', null),
    photo('p4', 'AAAA0001'),
    { ...photo('p5', 'AAAA0005'), imageUrl: 'blob:local' },
  ]
  assert.deepEqual(photosToAnalyse(photos), [
    { tag: 'AAAA0001', imageUrl: 'https://firebasestorage.googleapis.com/p1.jpg' },
  ])
})

test('AI results join an existing line of the same item or start a new one', () => {
  const photos = [photo('p1', 'AAAA0001'), photo('p2', 'AAAA0002'), photo('p3', 'AAAA0003'), photo('p4', 'AAAA0004')]
  const plan = planPhotoAssignments(
    photos,
    ['AAAA0001', 'AAAA0002', 'AAAA0003'],
    [{ tag: 'AAAA0001', itemId: 'i-shirt' }, { tag: 'AAAA0002', itemId: 'i-dress' }, { tag: 'AAAA0003', itemId: null }],
    [{ orderItemId: 'line-shirt', itemId: 'i-shirt' }],
  )
  assert.deepEqual(plan, {
    groups: [
      { itemId: 'i-shirt', orderItemId: 'line-shirt', photoIds: ['p1'] },
      { itemId: 'i-dress', orderItemId: null, photoIds: ['p2'] },
    ],
    unmatched: 1,
  })
})

test('a tag missing from the AI results stays unmatched', () => {
  const plan = planPhotoAssignments([photo('p1', 'AAAA0001')], ['AAAA0001'], [], [])
  assert.deepEqual(plan, { groups: [], unmatched: 1 })
})
