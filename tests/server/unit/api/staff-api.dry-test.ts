import assert from 'node:assert/strict'
import type { VercelRequest } from '@vercel/node'
import { ApiGateway } from '../../../../server/shared/http/api-gateway.js'
import { ApiError } from '../../../../server/shared/http/api-error.js'
import { StaffService } from '../../../../server/modules/staff/staff.service.js'
import { SheetsApiClient, type SheetsApiValue } from '../../../../server/shared/repositories/sheets-api.client.js'
import { employeeRoles, isEmployeeRole, registerStaffBodySchema, staffReadRoleSchema, staffRoleSchema, staffSchema, staffSecretaryStatusSchema, updateStaffBodySchema } from '../../../../contracts/staff/staff-api.schema.js'

assert.deepEqual(employeeRoles, ['staff', 'intake', 'customer_service', 'delivery'])
for (const role of employeeRoles) {
  assert.equal(isEmployeeRole(role), true)
  assert.equal(staffRoleSchema.parse(role), role)
  assert.equal(updateStaffBodySchema.parse({ role }).role, role)
  assert.equal(staffSecretaryStatusSchema.parse({ enabled: true, role }).role, role)
}
for (const role of ['admin', 'device', 'assistant', 'visitor', 'STAFF', null, undefined, 0, ['staff']]) {
  assert.equal(isEmployeeRole(role), false)
}
assert.equal(staffRoleSchema.safeParse('assistant').success, false)
assert.equal(staffReadRoleSchema.parse('assistant'), 'assistant')

const previousSpreadsheetId = process.env.STAFF_SPREADSHEET_ID
process.env.STAFF_SPREADSHEET_ID = 'test-staff'
const { createStaffRoutes } = await import('../../../../server/modules/staff/staff.module.js')
if (previousSpreadsheetId === undefined) delete process.env.STAFF_SPREADSHEET_ID
else process.env.STAFF_SPREADSHEET_ID = previousSpreadsheetId

const header = ['Email', 'Name', 'Role', 'Active', 'StaffId', 'Phone', 'Address', 'Position', 'StartDate', 'Departments']
const rows: SheetsApiValue[][] = [
  ['OWNER@EXAMPLE.COM', 'Owner', 'admin', true, '', '0800000000', '', '', 46023],
  ['worker@example.com', 'Worker', 'staff', true, 'worker-id', 812345678, 'Home', 'Washing', '2026-01-01', ' Ironing, Washing, , Unknown, Washing'],
  ['', 'Absent', 'admin', true, 'absent-id'],
  ['admin@example.com', 'Admin', 'admin', true, 'admin-id', '', '', '', ''],
  ['inactive@example.com', 'Inactive', 'staff', false, 'inactive-id', '', '', '', 'not-a-date'],
  ['device@example.com', 'Device', 'device', true, 'device-id'],
  ['secretary@example.invalid', 'Secretary Name', 'assistant', true, 'AI-worker-id'],
  ['former-secretary@example.invalid', 'Previous Secretary', 'assistant', false, 'AI-inactive-id'],
]
const writes: { url: string; body: Record<string, unknown> }[] = []
const fetchImpl: typeof fetch = async (input, init) => {
  const url = new URL(String(input))
  assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer test-access-token')
  if (!init?.method || init.method === 'GET') {
    assert.equal(url.searchParams.get('valueRenderOption'), 'UNFORMATTED_VALUE')
    const range = decodeURIComponent(url.pathname.split('/values/')[1]!)
    return Response.json({ values: range.endsWith('!1:1') ? [header] : rows })
  }
  const body = JSON.parse(String(init.body)) as Record<string, unknown>
  writes.push({ url: url.toString(), body })
  if (url.pathname.endsWith(':append')) {
    const values = body.values as SheetsApiValue[][]
    rows.push(values[0]!)
    return Response.json({ updates: {
      updatedRows: 1, updatedRange: `Staff!A${rows.length + 1}:J${rows.length + 1}`,
      updatedData: { values },
    } })
  }
  const data = body.data as { range: string; values: SheetsApiValue[][] }[]
  for (const change of data) {
    const match = /^Staff!([A-Z]+)(\d+)$/.exec(change.range)!
    const column = match[1]!.charCodeAt(0) - 65
    rows[Number(match[2]) - 2]![column] = change.values[0]![0]!
  }
  return Response.json({ responses: data.map(() => ({})) })
}
const service = new StaffService(new SheetsApiClient({
  spreadsheetId: 'test-staff', sheetName: 'Staff', fetchImpl,
  accessTokenProvider: async () => 'test-access-token',
}))
const routes = createStaffRoutes(service)
const gateway = new ApiGateway({ staff: async () => routes }, async () => {
  throw new Error('Staff requests must use identity authentication')
}, async (req) => {
  const token = req.headers.authorization
  if (typeof token !== 'string' || token === 'Bearer bad') throw ApiError.unauthorized()
  const email = token.slice('Bearer '.length).trim().toLowerCase()
  const listed = rows.find((row) => String(row[0]).toLowerCase() === email && row[3] === true)
  const role = listed?.[2]
  return { email, staff: role === 'admin' || role === 'staff' || role === 'device' ? { staffId: String(listed![4] ?? '').trim(), email, name: String(listed![1]), role, departments: [] } : undefined }
})
const call = (method: string, path: string, email?: string, body?: unknown) => gateway.handleRequest({
  method, url: path, query: {}, headers: email ? { authorization: `Bearer ${email}` } : {}, body,
} as VercelRequest)
const data = (result: { body: unknown }) => (result.body as { data: unknown }).data

const previousProjectId = process.env.FIREBASE_PROJECT_ID
process.env.FIREBASE_PROJECT_ID = 'staff-test-project'
try {
  const realIdentityGateway = new ApiGateway({ staff: async () => routes }, async () => {
    throw new Error('Staff requests must not require the allowlist authenticator')
  })
  assert.equal((await realIdentityGateway.handleRequest({
    method: 'GET', url: '/api/staff', query: {}, headers: {},
  } as VercelRequest)).status, 401)
  assert.equal((await realIdentityGateway.handleRequest({
    method: 'GET', url: '/api/staff', query: {}, headers: { authorization: 'Bearer bad' },
  } as VercelRequest)).status, 401)
  for (const authorization of [undefined, 'Bearer bad']) {
    assert.equal((await realIdentityGateway.handleRequest({
      method: 'GET', url: '/api/staff/me', query: {},
      headers: authorization ? { authorization } : {},
    } as VercelRequest)).status, 401)
  }
} finally {
  if (previousProjectId === undefined) delete process.env.FIREBASE_PROJECT_ID
  else process.env.FIREBASE_PROJECT_ID = previousProjectId
}

for (const [method, path] of [
  ['GET', '/api/staff/me'], ['GET', '/api/staff/directory'], ['POST', '/api/staff'],
  ['GET', '/api/staff/worker-id'], ['PATCH', '/api/staff/worker-id'],
]) {
  assert.equal((await call(method!, path!)).status, 401)
  assert.equal((await call(method!, path!, 'bad')).status, 401)
}
const ownerMe = await call('GET', '/api/staff/me', 'owner@example.com')
assert.equal(ownerMe.status, 200)
assert.equal(staffSchema.parse(data(ownerMe)).startDate, '2026-01-01')
const junkDateMe = await call('GET', '/api/staff/me', 'inactive@example.com')
assert.equal(junkDateMe.status, 200)
assert.equal(staffSchema.parse(data(junkDateMe)).startDate, '')
for (const [value, expected] of [
  [46023.75, '2026-01-01'], [0, '1899-12-30'], ['2024-02-29', '2024-02-29'],
  ['2026-02-30', ''], ['46023', ''], [true, ''], [null, ''], [1e20, ''],
] as const) {
  rows[0]![8] = value
  const result = await call('GET', '/api/staff/me', 'owner@example.com')
  assert.equal(result.status, 200)
  assert.equal(staffSchema.parse(data(result)).startDate, expected)
}
rows[0]![8] = 46023
assert.equal((await call('GET', '/api/staff/me', 'new@example.com')).status, 404)
const registered = await call('POST', '/api/staff', ' NEW@EXAMPLE.COM ', {
  name: ' New Staff ', phone: ' 0812345678 ', address: ' Home ',
})
assert.equal(registered.status, 201)
const newStaff = staffSchema.parse(data(registered))
assert.match(newStaff.staffId, /^[0-9a-f]{8}$/)
assert.deepEqual(newStaff, {
  staffId: newStaff.staffId, email: 'new@example.com', name: 'New Staff', phone: '0812345678',
  address: 'Home', role: null, active: false, position: '', startDate: '', departments: [],
})
assert.equal(new URL(writes[0]!.url).searchParams.get('valueInputOption'), 'RAW')
assert.deepEqual(writes[0]!.body.values, [[
  'new@example.com', 'New Staff', '', false, newStaff.staffId, '0812345678', 'Home', '', '', '',
]])
assert.equal((await call('POST', '/api/staff', 'New@Example.com', {
  name: 'Duplicate', phone: '0', address: 'Home',
})).status, 409)
assert.equal(writes.length, 1)
assert.equal((await call('POST', '/api/staff', 'OWNER@example.com', {
  name: 'Duplicate', phone: '0', address: 'Home',
})).status, 409)
assert.deepEqual(data(await call('GET', '/api/staff/me', 'new@example.com')), newStaff)
assert.equal(staffSchema.parse(data(await call('GET', '/api/staff/me', 'inactive@example.com'))).active, false)
assert.equal(staffSchema.parse(data(await call('GET', '/api/staff/me', 'worker@example.com'))).phone, '812345678')

for (const email of ['worker@example.com', 'new@example.com', 'inactive@example.com', 'unlisted@example.com']) {
  assert.equal((await call('GET', '/api/staff', email)).status, email === 'worker@example.com' ? 200 : 401)
  for (const [method, path] of [['GET', '/api/staff/worker-id'], ['PATCH', '/api/staff/worker-id']]) {
    assert.equal((await call(method!, path!, email, { name: 'Changed' })).status, 403)
  }
}
assert.equal((await call('GET', '/api/staff', 'bad')).status, 401)
assert.equal((await call('GET', '/api/staff')).status, 401)
const listResult = await call('GET', '/api/staff', 'worker@example.com')
assert.equal(listResult.status, 200)
const list = (data(listResult) as unknown[]).map((row) => staffSchema.parse(row))
assert.equal(list.length, 6)
assert.equal(list[0]!.staffId, '')
assert.equal(list[0]!.startDate, '2026-01-01')
assert.equal(list[1]!.startDate, '2026-01-01')
assert.deepEqual(list[1]!.departments, ['Washing', 'Ironing'])
assert.equal(list.find((row) => row.staffId === 'inactive-id')!.startDate, '')
assert.equal(list.find((row) => row.staffId === 'inactive-id')!.active, false)
assert.deepEqual(list.find((row) => row.staffId === newStaff.staffId), newStaff)
const assistantDirectory = [
  { staffId: 'AI-worker-id', name: 'Secretary Name', role: 'assistant', active: true, departments: [] },
  { staffId: 'AI-inactive-id', name: 'Previous Secretary', role: 'assistant', active: false, departments: [] },
]
const expectedDirectory = [
  ...list.slice(0, -1).map(({ staffId, name, role, active, departments }) => ({ staffId, name, role, active, departments })),
  ...assistantDirectory,
  { staffId: newStaff.staffId, name: newStaff.name, role: null, active: false, departments: [] },
]
assert.deepEqual(await service.listAssistantIds(), new Set(assistantDirectory.map(row => row.staffId)))
for (const id of assistantDirectory.map(row => row.staffId)) {
  assert.equal((await call('GET', `/api/staff/${id}`, 'admin@example.com')).status, 404)
  assert.equal((await call('PATCH', `/api/staff/${id}`, 'admin@example.com', { role: 'staff' })).status, 404)
}
assert.equal((await call('GET', '/api/staff/me', 'secretary@example.invalid')).status, 404)
assert.equal((await call('POST', '/api/staff', 'secretary@example.invalid', { name: 'A', phone: '0', address: 'Home' })).status, 409)
assert.equal(updateStaffBodySchema.safeParse({ role: 'assistant' }).success, false)
for (const email of ['admin@example.com', 'worker@example.com', 'device@example.com']) {
  const directory = await call('GET', '/api/staff/directory', email)
  assert.equal(directory.status, 200)
  assert.deepEqual(data(directory), expectedDirectory)
}
const legacyDirectory = await routes.item!.handleRequest({
  method: 'GET', query: {}, headers: {}, params: { id: 'directory' }, body: undefined,
  staff: { staffId: 'AI', role: 'staff', email: 'ai@example.com', name: 'AI', departments: [] },
})
assert.deepEqual(data(legacyDirectory), expectedDirectory.filter((row) => row.role !== 'assistant'))
assert.equal((await call('GET', '/api/staff/directory', 'new@example.com')).status, 401)
assert.equal((await call('PATCH', '/api/staff/directory', 'admin@example.com', { name: 'Changed' })).status, 404)
assert.equal((await call('GET', '/api/staff/missing', 'admin@example.com')).status, 404)
assert.equal((await call('PATCH', '/api/staff/missing', 'admin@example.com', { active: true })).status, 404)
assert.equal((await call('PATCH', '/api/staff/absent-id', 'admin@example.com', { active: true })).status, 404)

const patched = await call('PATCH', '/api/staff/worker-id', 'admin@example.com', { phone: '0900000000', active: false })
assert.equal(patched.status, 200)
assert.equal(writes[1]!.body.valueInputOption, 'RAW')
assert.deepEqual(writes[1]!.body.data, [
  { range: 'Staff!F3', values: [['0900000000']] }, { range: 'Staff!D3', values: [[false]] },
])
const updated = staffSchema.parse(data(patched))
assert.equal(updated.phone, '0900000000')
assert.equal(updated.name, 'Worker')
assert.equal(updated.active, false)
for (const body of [{ role: 'staff' }, { active: false }, { role: 'admin' }, { active: true }]) {
  assert.equal((await call('PATCH', '/api/staff/admin-id', 'ADMIN@example.com', body)).status, 409)
}
assert.equal(writes.length, 2)
assert.equal((await call('PATCH', '/api/staff/admin-id', 'admin@example.com', { name: 'New Admin' })).status, 200)
assert.equal((await call('PATCH', `/api/staff/${newStaff.staffId}`, 'new@example.com', { name: 'Self edit' })).status, 403)

for (const body of [{}, { email: 'changed@example.com' }, { staffId: 'changed' }, { role: null }, { startDate: '2026-02-30' }]) {
  assert.equal((await call('PATCH', '/api/staff/worker-id', 'admin@example.com', body)).status, 422)
}
assert.equal(registerStaffBodySchema.safeParse({ name: ' ', phone: '0', address: 'Home' }).success, false)
assert.equal(registerStaffBodySchema.safeParse({ name: 'A', phone: '0', address: 'Home', email: 'x' }).success, false)
assert.equal(updateStaffBodySchema.safeParse({ startDate: '' }).success, true)
assert.equal(updateStaffBodySchema.safeParse({ startDate: '2026-10-03' }).success, true)
assert.equal(registerStaffBodySchema.safeParse({ name: 'A', phone: '0', address: 'Home', departments: [] }).success, false)
for (const departments of [null, 'Washing', ['washing'], ['Unknown'], [' Washing ']]) {
  assert.equal((await call('PATCH', '/api/staff/worker-id', 'admin@example.com', { departments })).status, 422)
}
for (const [departments, expected] of [
  [['Ironing', 'Washing', 'Ironing'], ['Washing', 'Ironing']],
  [[], []],
]) {
  const result = await call('PATCH', '/api/staff/worker-id', 'admin@example.com', { departments })
  assert.equal(result.status, 200)
  assert.deepEqual(staffSchema.parse(data(result)).departments, expected)
  assert.deepEqual(writes.at(-1)!.body.data, [{ range: 'Staff!J3', values: [[expected.join(', ')]] }])
  assert.deepEqual((await service.getById('worker-id')).departments, expected)
}

const reorderedHeader = ['Phone', 'StaffId', 'StartDate', 'Email', 'Position', 'Active', 'Address', 'Role', 'Name']
let appendValues: unknown
let updateValues: unknown
const reorderedService = new StaffService({
  readRange: async (range, options) => {
    assert.equal(options?.valueRenderOption, 'UNFORMATTED_VALUE')
    return range === '1:1' ? [reorderedHeader] : [[123, 'reordered-id', '', 'target@example.com', '', false, '', '', 'Target']]
  },
  appendRows: async (values, option) => {
    assert.equal(option, 'RAW')
    appendValues = values
    return { updates: { updatedRows: 1, updatedData: { values } } }
  },
  updateCells: async (values, option) => {
    assert.equal(option, 'RAW')
    updateValues = values
    return { responses: [] }
  },
})
assert.equal((await reorderedService.list())[0]!.phone, '123')
assert.deepEqual((await reorderedService.list())[0]!.departments, [])
const reorderedStaff = await reorderedService.register('another@example.com', { name: 'Another', phone: '001', address: 'Home' })
assert.deepEqual(reorderedStaff.departments, [])
assert.deepEqual(appendValues, [['001', reorderedStaff.staffId, '', 'another@example.com', '', false, 'Home', '', 'Another']])
await reorderedService.update('reordered-id', 'admin@example.com', { phone: '002', role: 'staff', active: true })
assert.deepEqual(updateValues, [
  { range: 'Staff!A2', values: [['002']] }, { range: 'Staff!H2', values: [['staff']] },
  { range: 'Staff!F2', values: [[true]] },
])
const previousUpdate = updateValues
for (const departments of [[], ['Washing']]) {
  await assert.rejects(
    reorderedService.update('reordered-id', 'admin@example.com', { departments, name: 'Changed' }),
    (error: unknown) => error instanceof ApiError && error.status === 409 && /missing the Departments column/.test(error.message),
  )
}
assert.equal(updateValues, previousUpdate)

const secretaryPath = '/api/staff/secretary/admin-id'
for (const method of ['GET', 'PATCH']) {
  assert.equal((await call(method, secretaryPath)).status, 401)
  for (const email of ['worker@example.com', 'device@example.com', 'new@example.com']) {
    assert.equal((await call(method, secretaryPath, email, { active: true })).status, 403)
  }
}
const rowSnapshot = rows.map(row => [...row])
const secretaryState = (exists: boolean, active: boolean) => ({ staffId: 'admin-id', assistantId: 'AI-admin-id', exists, active })
assert.deepEqual(data(await call('GET', secretaryPath, 'admin@example.com')), secretaryState(false, false))
const beforeDisableMissing = writes.length
assert.deepEqual(data(await call('PATCH', secretaryPath, 'admin@example.com', { active: false })), secretaryState(false, false))
assert.equal(writes.length, beforeDisableMissing)
assert.deepEqual(data(await call('PATCH', secretaryPath, 'admin@example.com', { active: true })), secretaryState(true, true))
assert.deepEqual(rows.at(-1), ['secretary+admin-id@example.invalid', 'เลขาของ New Admin', 'assistant', true, 'AI-admin-id', '', '', '', '', ''])
assert.equal(new URL(writes.at(-1)!.url).searchParams.get('valueInputOption'), 'RAW')
assert.deepEqual(rows.slice(0, -1), rowSnapshot, 'Enabling never changes an existing owner or colleague row')
const beforeRepeat = writes.length
await call('PATCH', secretaryPath, 'admin@example.com', { active: true })
assert.equal(writes.length, beforeRepeat)
assert.deepEqual(data(await call('PATCH', secretaryPath, 'admin@example.com', { active: false })), secretaryState(true, false))
assert.deepEqual(writes.at(-1)!.body.data, [{ range: `Staff!D${rows.length + 1}`, values: [[false]] }])
assert.deepEqual(data(await call('GET', secretaryPath, 'admin@example.com')), secretaryState(true, false))
const countBeforeReactivate = rows.length
await call('PATCH', secretaryPath, 'admin@example.com', { active: true })
assert.equal(rows.length, countBeforeReactivate)
assert.deepEqual(rows.slice(0, -1), rowSnapshot)
for (const body of [{}, { active: 'true' }, { active: true, name: 'Injected' }, { language: 'th' }, null]) {
  assert.equal((await call('PATCH', secretaryPath, 'admin@example.com', body)).status, 422)
}
for (const [id, expected] of [['missing', 404], ['inactive-id', 409], ['AI-worker-id', 409], ['device-id', 409], [newStaff.staffId, 409]]) {
  for (const method of ['GET', 'PATCH']) {
    assert.equal((await call(method, `/api/staff/secretary/${id}`, 'admin@example.com', { active: true })).status, expected)
  }
}
rows.push(['legacy@example.com', 'Legacy', 'staff', true, 'AI'])
assert.equal((await call('PATCH', '/api/staff/secretary/AI', 'admin@example.com', { active: true })).status, 409)
rows.pop()
for (const duplicate of [[...rows[3]!], [...rows.at(-1)!], ['', 'Duplicate without email', 'assistant', false, 'AI-admin-id']]) {
  const before: number = writes.length
  rows.push(duplicate)
  for (const method of ['GET', 'PATCH']) {
    assert.equal((await call(method, secretaryPath, 'admin@example.com', { active: true })).status, 409)
  }
  assert.equal(writes.length, before)
  rows.pop()
}
const secretaryRow = rows.at(-1)!
secretaryRow[2] = 'staff'
assert.equal((await call('PATCH', secretaryPath, 'admin@example.com', { active: false })).status, 409)
secretaryRow[2] = 'assistant'
await assert.rejects(service.getSecretary(' '), (error: unknown) => error instanceof ApiError && error.status === 422)
const reorderedSecretaryHeader = ['Active', 'Name', 'StaffId', 'Email', 'Phone', 'Address', 'Role', 'Position', 'StartDate']
const reorderedSecretaryRows: SheetsApiValue[][] = [[true, 'Owner', 'O1', 'owner@example.com', '', '', 'staff', '', '']]
const reorderedSecretary = new StaffService({
  readRange: async (range) => range === '1:1' ? [reorderedSecretaryHeader] : reorderedSecretaryRows,
  appendRows: async (values, option, width) => {
    assert.equal(option, 'RAW')
    assert.equal(width, 9)
    reorderedSecretaryRows.push(...values.map(row => [...row]))
    return { updates: { updatedRows: 1, updatedData: { values } } }
  },
  updateCells: async (changes, option) => {
    assert.equal(option, 'RAW')
    assert.deepEqual(changes, [{ range: 'Staff!A3', values: [[false]] }])
    reorderedSecretaryRows[1]![0] = false
    return { responses: [] }
  },
})
await reorderedSecretary.updateSecretary('O1', { active: true })
assert.deepEqual(reorderedSecretaryRows[1], [true, 'เลขาของ Owner', 'AI-O1', 'secretary+O1@example.invalid', '', '', 'assistant', '', ''])
await reorderedSecretary.updateSecretary('O1', { active: false })
assert.deepEqual(await reorderedSecretary.getSecretary('O1'), { staffId: 'O1', assistantId: 'AI-O1', exists: true, active: false })
const collidingEmail = new StaffService({
  readRange: async (range) => range === '1:1' ? [header] : [
    ['o@example.com', 'Owner', 'staff', true, 'O1'],
    ['secretary+o1@example.invalid', 'Other', 'staff', true, 'other'],
  ],
  appendRows: async () => { throw new Error('Must reject before append') },
  updateCells: async () => { throw new Error('Must reject before update') },
})
await assert.rejects(collidingEmail.updateSecretary('O1', { active: true }),
  (error: unknown) => error instanceof ApiError && error.status === 409)
console.log('staff API dry test passed')
