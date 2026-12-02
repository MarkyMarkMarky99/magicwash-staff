import assert from 'node:assert/strict'
import test from 'node:test'
import { applyIntakeAiResults, formatElapsed, garmentsToAnalyse } from '@/features/orders/utils/order-intake-ai'
import { doneUploads, garment } from './order-intake.fixtures'

test('only untyped, unanalysed garments with a finished upload are sent', () => {
  const garments = [
    garment('AAAA0001'),
    garment('AAAA0002', 'i-shirt', 'staff'),
    garment('AAAA0003', null, null, true),
    garment('AAAA0004'),
  ]
  const uploads = doneUploads('g-AAAA0001', 'g-AAAA0002', 'g-AAAA0003')
  assert.deepEqual(garmentsToAnalyse(garments, uploads), [
    { tag: 'AAAA0001', imageUrl: 'https://firebasestorage.googleapis.com/g-AAAA0001.jpg' },
  ])
})

test('AI results set the type and mark every sent garment analysed', () => {
  const garments = [garment('AAAA0001'), garment('AAAA0002'), garment('AAAA0003')]
  applyIntakeAiResults(garments, ['AAAA0001', 'AAAA0002'], [{ tag: 'AAAA0001', itemId: 'i-shirt' }, { tag: 'AAAA0002', itemId: null }])
  assert.deepEqual(garments.map((entry) => [entry.itemId, entry.typeSource, entry.analysed]), [
    ['i-shirt', 'ai', true],
    [null, null, true],
    [null, null, false],
  ])
})

test('a type chosen by staff is never overwritten by AI', () => {
  const garments = [garment('AAAA0001', 'i-dress', 'staff')]
  applyIntakeAiResults(garments, ['AAAA0001'], [{ tag: 'AAAA0001', itemId: 'i-shirt' }])
  assert.deepEqual([garments[0]!.itemId, garments[0]!.typeSource, garments[0]!.analysed], ['i-dress', 'staff', true])
})

test('a null result leaves the garment Uncategorized and a missing answer counts as null', () => {
  const garments = [garment('AAAA0001'), garment('AAAA0002')]
  applyIntakeAiResults(garments, ['AAAA0001', 'AAAA0002'], [{ tag: 'AAAA0001', itemId: null }])
  assert.deepEqual(garments.map((entry) => [entry.itemId, entry.analysed]), [[null, true], [null, true]])
})

test('analysed garments are not sent again', () => {
  const garments = [garment('AAAA0001')]
  applyIntakeAiResults(garments, ['AAAA0001'], [])
  assert.deepEqual(garmentsToAnalyse(garments, doneUploads('g-AAAA0001')), [])
})

test('elapsed time reads m:ss', () => {
  assert.equal(formatElapsed(0), '0:00')
  assert.equal(formatElapsed(7.9), '0:07')
  assert.equal(formatElapsed(65), '1:05')
  assert.equal(formatElapsed(600), '10:00')
  assert.equal(formatElapsed(-3), '0:00')
})
