import assert from 'node:assert/strict'
import test from 'node:test'
import { canCreateOrder, garmentImageUrl, orderApproveBlockReason } from '@/features/orders/utils/order-intake-draft'
import { groupOrderIntakeGarments } from '@/features/orders/utils/order-intake-items'
import { doneUploads, garment, photo } from './order-intake.fixtures'

const catalog = [
  { id: 'i-shirt', displayNameTh: 'เสื้อเชิ้ต', displayNameEn: 'Shirt' },
  { id: 'i-dress', displayNameTh: 'ชุดเดรส', displayNameEn: 'Dress' },
]

function state(overrides: Partial<Parameters<typeof canCreateOrder>[0]> & { garments: Parameters<typeof canCreateOrder>[0]['garments'] }) {
  return {
    photos: [],
    rows: groupOrderIntakeGarments(overrides.garments, catalog).rows,
    uploads: doneUploads(...overrides.garments.map((entry) => entry.id)),
    aiRunning: false,
    writesPending: false,
    ...overrides,
  }
}

function stored(tag: string, itemId: string | null) {
  return { ...garment(tag, itemId), photoId: `photo-${tag}`, writeStatus: 'saved' as const }
}

test('Approve is enabled when every garment is assigned and saved and other uploads are done', () => {
  const garments = [stored('AAAA0001', 'i-shirt'), stored('AAAA0002', 'i-dress')]
  assert.equal(canCreateOrder(state({ garments, photos: [photo('p1')], uploads: doneUploads('g-AAAA0001', 'g-AAAA0002', 'p1') })), true)
})

test('Approve is disabled with no garments', () => {
  assert.equal(canCreateOrder(state({ garments: [] })), false)
})

test('Approve is disabled while Uncategorized holds a garment', () => {
  const garments = [stored('AAAA0001', 'i-shirt'), stored('AAAA0002', null)]
  assert.equal(canCreateOrder(state({ garments })), false)
})

test('Approve is disabled while AI is running', () => {
  assert.equal(canCreateOrder(state({ garments: [garment('AAAA0001', 'i-shirt', 'ai')], aiRunning: true })), false)
})

test('Approve is disabled while any garment or order photo is uploading, failed or missing', () => {
  const garments = [garment('AAAA0001', 'i-shirt', 'staff')]
  for (const status of [{ status: 'uploading' as const, url: null }, { status: 'failed' as const, url: null }]) {
    assert.equal(canCreateOrder(state({ garments, uploads: { 'g-AAAA0001': status } })), false)
    assert.equal(canCreateOrder(state({ garments, photos: [photo('p1')], uploads: { ...doneUploads('g-AAAA0001'), p1: status } })), false)
  }
  assert.equal(canCreateOrder(state({ garments, uploads: {} })), false)
})

test('the Approve block reason names the first thing in the way and is null when ready', () => {
  const ready = [stored('AAAA0001', 'i-shirt')]
  const waiting = [garment('AAAA0001', 'i-shirt', 'staff')]
  assert.equal(orderApproveBlockReason(state({ garments: [] })), 'Add at least one garment')
  assert.equal(orderApproveBlockReason(state({ garments: ready, aiRunning: true })), 'AI is analysing')
  assert.equal(orderApproveBlockReason(state({ garments: [stored('AAAA0002', null)] })), 'Choose a type for every garment')
  assert.equal(orderApproveBlockReason(state({ garments: waiting, uploads: { 'g-AAAA0001': { status: 'uploading', url: null } } })), 'Photos still uploading')
  assert.equal(orderApproveBlockReason(state({ garments: waiting, uploads: { 'g-AAAA0001': { status: 'failed', url: null } } })), 'A photo failed to upload')
  assert.equal(orderApproveBlockReason(state({ garments: waiting })), 'Saving garment photos')
  assert.equal(orderApproveBlockReason(state({ garments: [{ ...waiting[0]!, writeStatus: 'failed' }] })), 'A garment photo failed to save')
  assert.equal(orderApproveBlockReason(state({ garments: ready, uploads: {}, writesPending: true })), 'Saving garment photos')
  assert.equal(orderApproveBlockReason(state({ garments: ready, uploads: {} })), null)
})

test('a garment image URL exists only once its upload is done', () => {
  const entry = garment('AAAA0001')
  assert.equal(garmentImageUrl(entry, {}), null)
  assert.equal(garmentImageUrl(entry, { 'g-AAAA0001': { status: 'uploading', url: null } }), null)
  assert.equal(garmentImageUrl(entry, doneUploads('g-AAAA0001')), 'https://firebasestorage.googleapis.com/g-AAAA0001.jpg')
})
