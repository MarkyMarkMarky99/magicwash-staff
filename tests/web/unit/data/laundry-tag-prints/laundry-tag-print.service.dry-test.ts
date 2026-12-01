import assert from 'node:assert/strict'
import { createLaundryTagPrintRequest } from '../../../../../src/data/laundry-tag-prints/laundry-tag-print.service'

const request = createLaundryTagPrintRequest('1999', 3)
assert.equal(request.customerIndex, '1999')
assert.equal(request.totalCount, 3)
assert.deepEqual(request.tags.map((tag) => tag.sequence), [1, 2, 3])
assert.equal(new Set(request.tags.map((tag) => tag.tagId)).size, 3)
assert.ok(request.tags.every((tag) => /^MWG-[0-9A-Za-z]{8}$/.test(tag.tagId)))
const largeRequest = createLaundryTagPrintRequest('1999', 205)
assert.equal(largeRequest.totalCount, 205)
assert.equal(largeRequest.tags.length, 205)
assert.throws(() => createLaundryTagPrintRequest('1999', 0))
assert.throws(() => createLaundryTagPrintRequest('1999', 1000))
assert.throws(() => createLaundryTagPrintRequest('1999', 1.5))

console.log('laundry tag print service dry tests passed')
