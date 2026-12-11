import assert from 'node:assert/strict'
import test from 'node:test'
import { billingDraftSchema } from '../../../contracts/ai-gateway/billing-draft.schema.js'
import {
  cancelPersonalAssignment,
  cancelTeamAgentReminder,
  completePersonalAssignment,
  createPersonalAssignment,
  fetchAssignmentPhotoUrls,
  getTeamAgentImage,
  getTeamAgentNotes,
  getTeamAgentHistory,
  listPersonalAssignments,
  listTeamAgentReminders,
  markTeamAgentRead,
  sendTeamAgentMessage,
} from '../../../shared/ai-gateway/tasks/team-agent.js'
import { AiGatewayError } from '../../../shared/ai-gateway/ai-gateway.errors.js'

const access = { agentId: 'appointments' as const, baseUrl: 'http://stub.invalid/', getToken: async () => 'token-1' }
const event = { id: 'e1', at: '2026-11-16 09:00:00', kind: 'staff', speaker: { staffId: 'S1', name: 'Mali' }, text: 'hi' }
const reminder = { id: 'r1', dueAt: '2026-11-17 09:00:00', note: 'call', createdAt: '2026-11-16 09:00:00', status: 'pending' }

test('send posts the chat task and returns the accepted turn', async () => {
  const accepted = await sendTeamAgentMessage({ ...access, message: 'book', fetchImpl: async (url, init) => {
    assert.equal(url, 'http://stub.invalid/tasks/chat')
    assert.equal(init?.method, 'POST')
    assert.deepEqual(JSON.parse(init!.body as string).input, { agentId: 'appointments', message: 'book' })
    assert.equal((init!.headers as Record<string, string>).Authorization, 'Bearer token-1')
    return Response.json({ ok: true, requestId: 'r', task: 'chat', taskVersion: 1, ms: 1, result: { accepted: true, turnId: 't1', eventId: 'e2' } }, { status: 202 })
  } })
  assert.deepEqual(accepted, { accepted: true, turnId: 't1', eventId: 'e2' })
})

test('send with images posts multipart with reference attachments and allows an empty message', async () => {
  const jpeg = new Blob(['a'], { type: 'image/jpeg' })
  const png = new Blob(['b'], { type: 'image/png' })
  const accepted = await sendTeamAgentMessage({ ...access, message: '', files: [{ blob: jpeg, filename: 'image-1.jpg' }, { blob: png, filename: 'image-2.png' }], fetchImpl: async (url, init) => {
    assert.equal(url, 'http://stub.invalid/tasks/chat')
    assert.equal((init!.headers as Record<string, string>).Authorization, 'Bearer token-1')
    assert.equal((init!.headers as Record<string, string>)['Content-Type'], undefined)
    const form = init!.body as FormData
    const request = JSON.parse(form.get('request') as string)
    assert.deepEqual(request.input, { agentId: 'appointments', message: '' })
    assert.deepEqual(request.attachments, [{ file: 'file0', role: 'reference' }, { file: 'file1', role: 'reference' }])
    assert.equal((form.get('file0') as File).name, 'image-1.jpg')
    assert.equal((form.get('file1') as File).name, 'image-2.png')
    return Response.json({ ok: true, requestId: 'r', task: 'chat', taskVersion: 1, ms: 1, result: { accepted: true, turnId: 't1', eventId: 'e2' } }, { status: 202 })
  } })
  assert.equal(accepted.eventId, 'e2')
})

test('send rejects bad attachments without a request', async () => {
  const noRequest = async () => { throw new Error('no request') }
  const good = { blob: new Blob(['a'], { type: 'image/jpeg' }), filename: 'a.jpg' }
  for (const files of [
    [good, good, good, good],
    [{ blob: new Blob(['a'], { type: 'image/gif' }), filename: 'a.gif' }],
    [{ blob: new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/jpeg' }), filename: 'big.jpg' }],
  ]) {
    await assert.rejects(sendTeamAgentMessage({ ...access, message: 'x', files, fetchImpl: noRequest }),
      (error: unknown) => error instanceof AiGatewayError && error.code === 'INVALID_ATTACHMENT')
  }
})

test('image fetch sends the bearer token and returns a blob', async () => {
  const blob = await getTeamAgentImage({ ...access, id: 'img/1', fetchImpl: async (url, init) => {
    assert.equal(url, 'http://stub.invalid/agents/appointments/images/img%2F1')
    assert.equal(init?.method, 'GET')
    assert.equal((init!.headers as Record<string, string>).Authorization, 'Bearer token-1')
    return new Response(new Blob(['png-bytes'], { type: 'image/png' }), { headers: { 'Content-Type': 'image/png' } })
  } })
  assert.equal(blob.type, 'image/png')
  assert.equal(await blob.text(), 'png-bytes')
  await assert.rejects(getTeamAgentImage({ ...access, id: 'x', fetchImpl: async () => Response.json({ ok: false, requestId: null, task: null, error: { code: 'NOT_FOUND', message: 'No image' } }, { status: 404 }) }),
    (error: unknown) => error instanceof AiGatewayError && error.status === 404)
  await assert.rejects(getTeamAgentImage({ ...access, id: 'x', fetchImpl: async () => new Response('boom', { status: 500 }) }),
    (error: unknown) => error instanceof AiGatewayError && error.code === 'INVALID_RESPONSE')
})

test('history events keep images metadata', async () => {
  const history = await getTeamAgentHistory({ ...access, fetchImpl: async () => Response.json({
    events: [{ ...event, images: [{ id: 'img1', name: 'a.jpg', type: 'image/jpeg' }] }, event], busy: false,
  }) })
  assert.deepEqual(history.events[0]!.images, [{ id: 'img1', name: 'a.jpg', type: 'image/jpeg' }])
  assert.equal(history.events[1]!.images, undefined)
})

test('billing history keeps checked drafts and drops invalid proposals without losing events', async () => {
  const proposal = {
    orderId: 'ORD-1',
    customerId: 'CUS-1',
    lines: [{
      description: 'Jacket',
      quantity: 1,
      unit: 'piece',
      unitPrice: 150,
      orderItemIds: ['ITEM-1'],
      source: 'customer-history',
      photoMatch: 'probable',
      reason: 'Most recent price',
      citations: [{
        invoiceItemId: 'INV-ITEM-1', invoiceNumber: 'INV-1', issuedDate: '2026-11-01', customerId: 'CUS-1',
        orderId: null, tagId: null, photoUrl: null, description: 'Jacket', quantity: 1, unit: 'piece', unitPrice: 150,
      }],
      priceListRow: { itemCode: 'SKU-1', serviceType: 'WSIR', priceGroup: 'DEFAULT', unit: 'piece', price: 200 },
    }],
    warnings: [{ message: 'Check the photo match', lineIndex: 0 }],
  }
  const invalid = { ...proposal, lines: [{ ...proposal.lines[0], unitPrice: '150' }] }
  const savedDraft = { ...proposal, draftInvoiceNumber: 'INV261200000043' }
  assert.deepEqual(billingDraftSchema.parse(proposal), proposal)
  assert.equal(billingDraftSchema.safeParse(invalid).success, false)

  const history = await getTeamAgentHistory({ ...access, agentId: 'billing', fetchImpl: async (url) => {
    assert.equal(url, 'http://stub.invalid/agents/billing/history')
    return Response.json({
      events: [
        { ...event, id: 'valid', kind: 'agent', proposal },
        { ...event, id: 'saved', kind: 'agent', proposal: savedDraft },
        { ...event, id: 'invalid', kind: 'agent', proposal: invalid },
        { ...event, id: 'null', kind: 'agent', proposal: null },
        event,
      ],
      busy: false,
    })
  } })
  assert.deepEqual(history.events.map(({ id, proposal }) => [id, proposal]), [
    ['valid', proposal], ['saved', savedDraft], ['invalid', null], ['null', null], [event.id, undefined],
  ])
})

test('send rejects an empty message without a request', async () => {
  await assert.rejects(sendTeamAgentMessage({ ...access, message: '  ', fetchImpl: async () => { throw new Error('no request') } }),
    (error: unknown) => error instanceof AiGatewayError && error.code === 'INVALID_INPUT')
})

test('history keeps valid cards and converts an invalid card to null without losing the event', async () => {
  const agentEvent = { ...event, kind: 'agent', text: 'Order ready' }
  const card = { type: 'bubble', title: 'Ready', body: [{ type: 'text', text: 'Packed bag' }] }
  const validEvent = { ...agentEvent, id: 'valid', card }
  const invalidEvent = { ...agentEvent, id: 'invalid', card: { ...card, body: [] } }
  const history = await getTeamAgentHistory({ ...access, fetchImpl: async () => Response.json({
    events: [invalidEvent, validEvent], busy: true, readId: 'valid',
  }) })

  assert.deepEqual(history, {
    events: [{ ...invalidEvent, card: null }, validEvent], busy: true, readId: 'valid',
  })
})

test('history sends after and limit and accepts a bare or enveloped body', async () => {
  for (const wrap of [false, true]) {
    const body = { events: [event], busy: true, readId: 'e0' }
    const history = await getTeamAgentHistory({ ...access, after: 'e0', limit: 50, fetchImpl: async (url, init) => {
      assert.equal(url, 'http://stub.invalid/agents/appointments/history?after=e0&limit=50')
      assert.equal(init?.method, 'GET')
      return Response.json(wrap ? { ok: true, requestId: 'r', task: 'x', taskVersion: 1, ms: 1, result: body } : body)
    } })
    assert.equal(history.busy, true)
    assert.equal(history.events[0]!.id, 'e1')
    assert.equal(history.readId, 'e0')
  }
})

test('history without options has no query string', async () => {
  await getTeamAgentHistory({ ...access, fetchImpl: async (url) => {
    assert.equal(url, 'http://stub.invalid/agents/appointments/history')
    return Response.json({ events: [], busy: false })
  } })
})

test('reminders list, cancel and notes use their endpoints', async () => {
  assert.deepEqual(await listTeamAgentReminders({ ...access, fetchImpl: async (url) => {
    assert.equal(url, 'http://stub.invalid/agents/appointments/reminders')
    return Response.json({ reminders: [reminder] })
  } }), [reminder])
  const cancelled = await cancelTeamAgentReminder({ ...access, id: 'r/1', fetchImpl: async (url, init) => {
    assert.equal(url, 'http://stub.invalid/agents/appointments/reminders/r%2F1/cancel')
    assert.equal(init?.method, 'POST')
    return Response.json({ reminder: { ...reminder, status: 'cancelled' } })
  } })
  assert.equal(cancelled.status, 'cancelled')
  const notes = await getTeamAgentNotes({ ...access, fetchImpl: async () => Response.json({ files: [{ name: 'a.md', content: 'x', updatedAt: '2026-11-16 09:00:00' }] }) })
  assert.equal(notes[0]!.name, 'a.md')
})

test('error envelope and invalid bodies become AiGatewayError', async () => {
  await assert.rejects(getTeamAgentNotes({ ...access, fetchImpl: async () => Response.json({ ok: false, requestId: null, task: null, error: { code: 'FORBIDDEN', message: 'Admins only' } }, { status: 403 }) }),
    (error: unknown) => error instanceof AiGatewayError && error.code === 'FORBIDDEN' && error.status === 403)
  await assert.rejects(getTeamAgentNotes({ ...access, fetchImpl: async () => Response.json({ nope: true }) }),
    (error: unknown) => error instanceof AiGatewayError && error.code === 'INVALID_RESPONSE')
})

test('washing and ironing use their own paths and agent id', async () => {
  for (const agentId of ['washing', 'ironing'] as const) {
    const washing = { ...access, agentId }
    await sendTeamAgentMessage({ ...washing, message: 'hi', fetchImpl: async (_url, init) => {
      assert.deepEqual(JSON.parse(init!.body as string).input, { agentId, message: 'hi' })
      return Response.json({ ok: true, requestId: 'r', task: 'chat', taskVersion: 1, ms: 1, result: { accepted: true, turnId: 't1', eventId: 'e2' } }, { status: 202 })
    } })
    await getTeamAgentHistory({ ...washing, after: 'e0', fetchImpl: async (url) => {
      assert.equal(url, `http://stub.invalid/agents/${agentId}/history?after=e0`)
      return Response.json({ events: [], busy: false })
    } })
    await getTeamAgentImage({ ...washing, id: 'i1', fetchImpl: async (url) => {
      assert.equal(url, `http://stub.invalid/agents/${agentId}/images/i1`)
      return new Response(new Blob(['x'], { type: 'image/png' }), { headers: { 'Content-Type': 'image/png' } })
    } })
    await listTeamAgentReminders({ ...washing, fetchImpl: async (url) => {
      assert.equal(url, `http://stub.invalid/agents/${agentId}/reminders`)
      return Response.json({ reminders: [] })
    } })
    await cancelTeamAgentReminder({ ...washing, id: 'r1', fetchImpl: async (url) => {
      assert.equal(url, `http://stub.invalid/agents/${agentId}/reminders/r1/cancel`)
      return Response.json({ reminder })
    } })
    await getTeamAgentNotes({ ...washing, fetchImpl: async (url) => {
      assert.equal(url, `http://stub.invalid/agents/${agentId}/notes`)
      return Response.json({ files: [] })
    } })
  }
})

test('history accepts close and reopen action events', async () => {
  const history = await getTeamAgentHistory({ ...access, agentId: 'washing', fetchImpl: async () => Response.json({
    events: ['close', 'reopen'].map((type, index) => ({ ...event, id: `a${index}`, kind: 'action', text: type, action: { type, outcome: 'ok' } })), busy: false,
  }) })
  assert.deepEqual(history.events.map(item => item.action?.type), ['close', 'reopen'])
})

const personal = { ...access, agentId: 'personal' as const }

test('read posts the event id and uses the same personal target parameters as history', async () => {
  assert.deepEqual(await markTeamAgentRead({ ...personal, staffId: 'S2', staffName: 'Mali M', eventId: 'e1', fetchImpl: async (url, init) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/read?staffId=S2&staffName=Mali+M')
    assert.equal(init?.method, 'POST')
    assert.deepEqual(JSON.parse(init!.body as string), { eventId: 'e1' })
    return Response.json({ readId: null })
  } }), { readId: null })
})

const assignment = {
  id: 'as1', version: 2, assigneeStaffId: 'S2', assigneeName: 'Mali', createdBy: { kind: 'admin', staffId: 'S1', name: 'Boss' },
  requestedByAdmin: 'S1', detail: 'Finish the coats', dueAt: '2026-11-19T10:00:00+07:00', status: 'open', reportTo: 'personal:S1',
  dueNotified: false, log: [{ at: '2026-11-18T09:00:00+07:00', by: 'S1', change: 'created' }], failedDeliveries: 1,
}

test('personal send, history, images, reminders and notes carry the optional staffId target', async () => {
  await sendTeamAgentMessage({ ...personal, staffId: 'S2', message: 'hi', fetchImpl: async (_url, init) => {
    assert.deepEqual(JSON.parse(init!.body as string).input, { agentId: 'personal', message: 'hi', staffId: 'S2' })
    return Response.json({ ok: true, requestId: 'r', task: 'chat', taskVersion: 1, ms: 1, result: { accepted: true, turnId: 't1', eventId: 'e2' } }, { status: 202 })
  } })
  await sendTeamAgentMessage({ ...personal, message: 'own', fetchImpl: async (_url, init) => {
    assert.deepEqual(JSON.parse(init!.body as string).input, { agentId: 'personal', message: 'own' })
    return Response.json({ ok: true, requestId: 'r', task: 'chat', taskVersion: 1, ms: 1, result: { accepted: true, turnId: 't1', eventId: 'e2' } }, { status: 202 })
  } })
  await getTeamAgentHistory({ ...personal, staffId: 'S2', after: 'e0', limit: 5, fetchImpl: async (url) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/history?after=e0&limit=5&staffId=S2')
    return Response.json({ events: [], busy: false })
  } })
  await getTeamAgentImage({ ...personal, staffId: 'S2', id: 'i1', fetchImpl: async (url) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/images/i1?staffId=S2')
    return new Response(new Blob(['x'], { type: 'image/png' }), { headers: { 'Content-Type': 'image/png' } })
  } })
  await listTeamAgentReminders({ ...personal, staffId: 'S2', fetchImpl: async (url) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/reminders?staffId=S2')
    return Response.json({ reminders: [] })
  } })
  await cancelTeamAgentReminder({ ...personal, staffId: 'S2', id: 'r1', fetchImpl: async (url, init) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/reminders/r1/cancel?staffId=S2')
    assert.equal(init?.method, 'POST')
    return Response.json({ reminder })
  } })
  await getTeamAgentNotes({ ...personal, staffId: 'S2', fetchImpl: async (url) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/notes?staffId=S2')
    return Response.json({ files: [] })
  } })
  await getTeamAgentNotes({ ...personal, fetchImpl: async (url) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/notes')
    return Response.json({ files: [] })
  } })
})

test('history supports the before cursor and refuses after together with before', async () => {
  await getTeamAgentHistory({ ...access, before: 'e9', limit: 200, fetchImpl: async (url) => {
    assert.equal(url, 'http://stub.invalid/agents/appointments/history?before=e9&limit=200')
    return Response.json({ events: [], busy: false })
  } })
  await assert.rejects(getTeamAgentHistory({ ...access, after: 'e1', before: 'e9', fetchImpl: async () => { throw new Error('no request') } }),
    (error: unknown) => error instanceof AiGatewayError && error.code === 'INVALID_INPUT')
})

test('history accepts the speaker role and the assignment action types', async () => {
  const types = ['assign', 'assignment-done', 'assignment-cancelled', 'assignment-overdue', 'assignment-closed']
  const history = await getTeamAgentHistory({ ...personal, fetchImpl: async () => Response.json({
    events: [
      { ...event, speaker: { staffId: 'S1', name: 'Boss', role: 'admin' } },
      { ...event, id: 'e2', speaker: { staffId: 'S1', name: 'Boss' } },
      ...types.map((type, index) => ({ ...event, id: `a${index}`, kind: 'action', text: type, speaker: null, action: { type, outcome: 'ok' } })),
    ], busy: false,
  }) })
  assert.equal(history.events[0]!.speaker?.role, 'admin')
  assert.equal(history.events[1]!.speaker?.role, undefined)
  assert.deepEqual(history.events.slice(2).map(item => item.action?.type), types)
})

test('assignments list and cancel use the personal admin endpoints', async () => {
  const listed = await listPersonalAssignments({ baseUrl: access.baseUrl, getToken: access.getToken, status: 'open', fetchImpl: async (url, init) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/assignments?status=open')
    assert.equal(init?.method, 'GET')
    assert.equal((init!.headers as Record<string, string>).Authorization, 'Bearer token-1')
    return Response.json({ assignments: [
      assignment,
      { ...assignment, id: 'as2', dueAt: null, assigneeName: null, createdBy: null, failedDeliveries: null, orderId: null },
      { ...assignment, id: 'as3', orderId: 'ORD-123', createdBy: { kind: 'agent', agentId: 'washing' } },
    ] })
  } })
  assert.equal(listed.length, 3)
  assert.equal(listed[0]!.failedDeliveries, 1)
  assert.equal(listed[0]!.orderId, undefined)
  assert.equal(listed[1]!.dueAt, null)
  assert.equal(listed[1]!.orderId, null)
  assert.equal(listed[2]!.orderId, 'ORD-123')
  assert.deepEqual(listed[2]!.createdBy, { kind: 'agent', agentId: 'washing' })
  const forStaff = await listPersonalAssignments({ baseUrl: access.baseUrl, getToken: access.getToken, status: 'open', staffId: 'stf 1', fetchImpl: async (url) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/assignments?status=open&staffId=stf+1')
    return Response.json({ assignments: [assignment] })
  } })
  assert.equal(forStaff.length, 1)
  const cancelled = await cancelPersonalAssignment({ baseUrl: access.baseUrl, getToken: access.getToken, id: 'as/1', fetchImpl: async (url, init) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/assignments/as%2F1/cancel')
    assert.equal(init?.method, 'POST')
    return Response.json({ assignment: { ...assignment, status: 'cancelled' } })
  } })
  assert.equal(cancelled.status, 'cancelled')
  await assert.rejects(listPersonalAssignments({ baseUrl: access.baseUrl, getToken: access.getToken, status: 'all', fetchImpl: async () => Response.json({ assignments: [{ ...assignment, status: 'weird' }] }) }),
    (error: unknown) => error instanceof AiGatewayError && error.code === 'INVALID_RESPONSE')
  await assert.rejects(listPersonalAssignments({ baseUrl: access.baseUrl, getToken: access.getToken, status: 'all', fetchImpl: async () => Response.json({ ok: false, requestId: null, task: null, error: { code: 'FORBIDDEN', message: 'Admins only' } }, { status: 403 }) }),
    (error: unknown) => error instanceof AiGatewayError && error.code === 'FORBIDDEN')
})

const createdLogEntry = { ...assignment.log[0]!, by: { kind: 'admin', staffId: 'S1', name: 'Boss' } }

test('create posts the assignment input and reads the enveloped row with brief photos and log', async () => {
  const input = {
    requestId: '507f6e32-ffff-4faa-8aaa-000000000001',
    assigneeStaffId: 'S2',
    detail: assignment.detail,
    dueAt: null,
    photos: [{ data: 'YWJj' }],
  }
  const photos = [{ id: 'p1', stage: 'brief', caption: null }]
  const created = await createPersonalAssignment({ ...access, fetchImpl: async (url, init) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/assignments')
    assert.equal(init?.method, 'POST')
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer token-1')
    assert.equal(new Headers(init?.headers).get('Content-Type'), 'application/json')
    assert.deepEqual(JSON.parse(String(init?.body)), input)
    return Response.json({
      ok: true, requestId: 'r', task: 'chat', taskVersion: 1, ms: 0,
      result: { assignment: { ...assignment, dueAt: null, failedDeliveries: undefined, photos, log: [{ ...createdLogEntry, digest: 'digest' }] } },
    })
  } }, input)
  assert.equal(created.id, assignment.id)
  assert.equal(created.status, 'open')
  assert.equal(created.dueAt, null)
  assert.equal(created.failedDeliveries, undefined)
  assert.deepEqual(created.photos, photos)
  assert.deepEqual(created.log, [createdLogEntry])
})

test('complete posts to the encoded done path and reads the enveloped row with all photos and log', async () => {
  const input = { requestId: '507f6e32-ffff-4faa-8aaa-000000000002', note: 'Coats finished', photos: [{ data: 'ZGVm' }] }
  const doneEntry = { at: '2026-11-19T09:30:00+07:00', by: { staffId: 'S2', name: 'Mali' }, change: 'done: Coats finished' }
  const photos = [{ id: 'p1', stage: 'brief', caption: null }, { id: 'p2', stage: 'proof', caption: null }]
  const done = await completePersonalAssignment({ ...access, fetchImpl: async (url, init) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/assignments/as%2F1/done')
    assert.equal(init?.method, 'POST')
    assert.deepEqual(JSON.parse(String(init?.body)), input)
    return Response.json({
      ok: true, requestId: 'r', task: 'chat', taskVersion: 1, ms: 0,
      result: { assignment: { ...assignment, id: 'as/1', status: 'done', failedDeliveries: undefined, photos, log: [createdLogEntry, doneEntry] } },
    })
  } }, 'as/1', input)
  assert.equal(done.id, 'as/1')
  assert.equal(done.status, 'done')
  assert.deepEqual(done.photos, photos)
  assert.deepEqual(done.log, [createdLogEntry, doneEntry])
})

test('create and complete give the gateway 45 seconds', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const requestId = '507f6e32-ffff-4faa-8aaa-000000000003'
  for (const write of [
    (gateway: typeof access) => createPersonalAssignment(gateway, { requestId, assigneeStaffId: 'S2', detail: assignment.detail, dueAt: null }),
    (gateway: typeof access) => completePersonalAssignment(gateway, 'as1', { requestId }),
  ]) {
    let signal: AbortSignal | null | undefined
    const gateway = { ...access, fetchImpl: async (_url: unknown, init?: RequestInit) => {
      signal = init?.signal
      return new Promise<Response>(() => {})
    } }
    const rejected = assert.rejects(write(gateway), { name: 'AiGatewayError', code: 'CLIENT_TIMEOUT' })
    await Promise.resolve()
    assert.ok(signal)
    t.mock.timers.tick(44_999)
    assert.equal(signal.aborted, false)
    t.mock.timers.tick(1)
    assert.equal(signal.aborted, true)
    await rejected
  }
})

test('assignment logs tolerate missing data, malformed logs and legacy entries', async () => {
  const rows = await listPersonalAssignments({ ...access, status: 'all', fetchImpl: async () => Response.json({
    assignments: [
      { ...assignment, log: undefined },
      { ...assignment, log: null },
      { ...assignment, log: [createdLogEntry, null, ...assignment.log] },
    ],
  }) })
  assert.deepEqual(rows.map(row => row.log), [[], [], [createdLogEntry]])
})

test('assignments carry photos, defaulting to none for older responses', async () => {
  const photo = { id: '5b0c1d0e-0000-4000-8000-000000000001', stage: 'brief', caption: null }
  const listed = await listPersonalAssignments({ baseUrl: access.baseUrl, getToken: access.getToken, status: 'all', fetchImpl: async () => Response.json({ assignments: [
    assignment,
    { ...assignment, id: 'as2', photos: [photo, { id: 'p2', stage: 'proof', caption: 'Done' }] },
  ] }) })
  assert.deepEqual(listed[0]!.photos, [])
  assert.deepEqual(listed[1]!.photos, [photo, { id: 'p2', stage: 'proof', caption: 'Done' }])
  const cancelled = await cancelPersonalAssignment({ baseUrl: access.baseUrl, getToken: access.getToken, id: 'as2', fetchImpl: async () => Response.json({ assignment: { ...assignment, status: 'cancelled', photos: [photo] } }) })
  assert.deepEqual(cancelled.photos, [photo])
  await assert.rejects(listPersonalAssignments({ baseUrl: access.baseUrl, getToken: access.getToken, status: 'all', fetchImpl: async () => Response.json({ assignments: [{ ...assignment, photos: [{ id: 'p', stage: 'other' }] }] }) }),
    (error: unknown) => error instanceof AiGatewayError && error.code === 'INVALID_RESPONSE')
})

test('system events carry assignment photo references and drop an invalid list', async () => {
  const reference = { assignmentId: 'as1', photoId: 'p1', stage: 'proof' }
  const history = await getTeamAgentHistory({ ...access, fetchImpl: async () => Response.json({ busy: false, events: [
    { ...event, id: 'e1', kind: 'system', assignmentPhotos: [reference] },
    { ...event, id: 'e2', kind: 'system', assignmentPhotos: [{ assignmentId: 'as1', photoId: 'p1', stage: 'nope' }] },
    { ...event, id: 'e3', kind: 'system' },
  ] }) })
  assert.deepEqual(history.events[0]!.assignmentPhotos, [reference])
  assert.equal(history.events[1]!.assignmentPhotos, null)
  assert.equal(history.events[2]!.assignmentPhotos, undefined)
})

test('photo urls post the ids once and validate the batch size', async () => {
  const urls = [{ id: 'p1', url: 'https://storage.invalid/p1?token=a', expiresAt: '2026-12-10T10:10:00.000Z' }]
  const result = await fetchAssignmentPhotoUrls({ baseUrl: access.baseUrl, getToken: access.getToken, photoIds: ['p1'], fetchImpl: async (url, init) => {
    assert.equal(url, 'http://stub.invalid/agents/personal/assignments/photo-urls')
    assert.equal(init?.method, 'POST')
    assert.deepEqual(JSON.parse(init!.body as string), { photoIds: ['p1'] })
    assert.equal((init!.headers as Record<string, string>).Authorization, 'Bearer token-1')
    return Response.json({ ok: true, requestId: 'r', task: 'chat', taskVersion: 1, ms: 0, result: { photos: urls } })
  } })
  assert.deepEqual(result, urls)
  const noRequest = async () => { throw new Error('no request') }
  for (const photoIds of [[], Array.from({ length: 21 }, (_, index) => `p${index}`)]) {
    await assert.rejects(fetchAssignmentPhotoUrls({ baseUrl: access.baseUrl, getToken: access.getToken, photoIds, fetchImpl: noRequest }),
      (error: unknown) => error instanceof AiGatewayError && error.code === 'INVALID_INPUT')
  }
  await assert.rejects(fetchAssignmentPhotoUrls({ baseUrl: access.baseUrl, getToken: access.getToken, photoIds: ['p1'], fetchImpl: async () => Response.json({ ok: true, requestId: 'r', task: 'chat', taskVersion: 1, ms: 0, result: { photos: [{ id: 'p1' }] } }) }),
    (error: unknown) => error instanceof AiGatewayError && error.code === 'INVALID_RESPONSE')
})
