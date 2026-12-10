import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { createPinia } from 'pinia'

mock.module('../../../../../src/shared/ai-gateway/ai-gateway.config.ts', {
  namedExports: { aiGatewayBaseUrl: () => 'http://stub.invalid', aiGatewayToken: async () => 'firebase-token' },
})

const { usePersonalAssignmentsStore } = await import('../../../../../src/data/team-agent/personal-assignments.store')
const base = { id: 'as1', assigneeStaffId: 'S1', detail: 'Finish the coats', status: 'open', version: 1 }
const createInput = { requestId: '507f6e32-ffff-4faa-8aaa-000000000001', assigneeStaffId: 'S1', detail: base.detail, dueAt: null }
const completeInput = { requestId: '507f6e32-ffff-4faa-8aaa-000000000002' }

function success(result: object): Response {
  return Response.json({ ok: true, requestId: 'r', task: 'chat', taskVersion: 1, ms: 0, result })
}

function failure(status: number, code: string, message: string): Response {
  return Response.json({ ok: false, requestId: null, task: 'chat', error: { code, message } }, { status })
}

test('loads on the same filter retain rows on failure and ignore older requests', async t => {
  const store = usePersonalAssignmentsStore(createPinia())
  const older = Promise.withResolvers<Response>()
  const responses = [
    Promise.resolve(success({ assignments: [base] })),
    older.promise,
    Promise.resolve(failure(503, 'BUSY', 'Try again soon')),
  ]
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, 'http://stub.invalid/agents/personal/assignments?status=all&staffId=S1')
    return responses.shift()!
  })

  await store.load('all', 'S1')
  const pending = store.load('all', 'S1')
  await store.load('all', 'S1')
  older.resolve(success({ assignments: [{ ...base, id: 'as-old' }] }))
  await pending

  assert.deepEqual(store.items.map(row => row.id), ['as1'])
  assert.equal(store.error, 'Try again soon')
  assert.equal(store.hasLoaded, true)
  assert.equal(store.loading, false)
})

test('a failed changed-filter load clears rows and cannot be overwritten by the previous filter', async t => {
  const store = usePersonalAssignmentsStore(createPinia())
  const previous = Promise.withResolvers<Response>()
  let firstLoad = true
  t.mock.method(globalThis, 'fetch', async url => {
    const staffId = new URL(String(url)).searchParams.get('staffId')
    if (staffId === 'S2') return failure(503, 'BUSY', 'Staff filter unavailable')
    assert.equal(staffId, 'S1')
    if (!firstLoad) return previous.promise
    firstLoad = false
    return success({ assignments: [base] })
  })

  await store.load('all', 'S1')
  const refresh = store.load('all', 'S1')
  await store.load('all', 'S2')
  previous.resolve(success({ assignments: [base] }))
  await refresh

  assert.deepEqual(store.items, [])
  assert.equal(store.hasLoaded, false)
  assert.equal(store.error, 'Staff filter unavailable')
})

test('writes preserve delivery counts, invalidate older refreshes and respect the active assignee', async t => {
  const store = usePersonalAssignmentsStore(createPinia())
  const refresh = Promise.withResolvers<Response>()
  let loaded = false
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (init?.method === 'GET') {
      if (loaded) return refresh.promise
      loaded = true
      return success({ assignments: [{ ...base, failedDeliveries: 4 }] })
    }
    if (String(url).endsWith('/done')) return success({ assignment: { ...base, status: 'done', version: 2 } })
    const { assigneeStaffId } = JSON.parse(String(init?.body))
    return success({ assignment: { ...base, id: `as-${assigneeStaffId}`, assigneeStaffId } })
  })

  await store.load('all', 'S1')
  const olderLoad = store.load('all', 'S1')
  const done = await store.complete('as1', completeInput)
  refresh.resolve(success({ assignments: [base] }))
  await olderLoad

  assert.equal(done.failedDeliveries, 4)
  assert.equal(store.items[0]?.status, 'done')
  assert.equal(store.items[0]?.failedDeliveries, 4)
  assert.equal(store.loading, false)

  await store.create({ ...createInput, assigneeStaffId: 'S2' })
  assert.deepEqual(store.items.map(row => row.id), ['as1'])
  const created = await store.create(createInput)
  assert.deepEqual(store.items.map(row => row.id), [created.id, 'as1'])
  assert.equal(store.items[0]?.failedDeliveries, 0)
})

test('a write completed during a filter change updates the current view and reloads an invalidated first list', async t => {
  const store = usePersonalAssignmentsStore(createPinia())
  const write = Promise.withResolvers<Response>()
  const firstList = Promise.withResolvers<Response>()
  const retriedList = Promise.withResolvers<void>()
  let requestedFilter = false
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (init?.method === 'POST') return write.promise
    const staffId = new URL(String(url)).searchParams.get('staffId')
    if (staffId === 'S1') return success({ assignments: [base] })
    assert.equal(staffId, 'S2')
    if (!requestedFilter) {
      requestedFilter = true
      return firstList.promise
    }
    retriedList.resolve()
    return success({ assignments: [{ ...base, id: 'as2', assigneeStaffId: 'S2' }] })
  })

  await store.load('all', 'S1')
  const pendingWrite = store.complete('as1', completeInput)
  const changedFilter = store.load('all', 'S2')
  write.resolve(success({ assignment: { ...base, status: 'done', version: 2 } }))
  await pendingWrite
  assert.deepEqual(store.items, [])
  firstList.resolve(success({ assignments: [] }))
  await changedFilter
  await retriedList.promise
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(store.items.map(row => row.id), ['as2'])
})

test('create and complete propagate typed gateway errors', async t => {
  const store = usePersonalAssignmentsStore(createPinia())
  t.mock.method(globalThis, 'fetch', async url => String(url).endsWith('/done')
    ? failure(409, 'CONFLICT', 'assignment is no longer open')
    : failure(413, 'PAYLOAD_TOO_LARGE', 'assignment request exceeds 5 MB'))
  await assert.rejects(store.create(createInput), {
    name: 'AiGatewayError', code: 'PAYLOAD_TOO_LARGE', status: 413, message: 'assignment request exceeds 5 MB',
  })
  await assert.rejects(store.complete('as1', completeInput), {
    name: 'AiGatewayError', code: 'CONFLICT', status: 409, message: 'assignment is no longer open',
  })
})
