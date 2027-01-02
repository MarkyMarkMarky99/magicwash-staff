import assert from 'node:assert/strict'
import type { VercelRequest } from '@vercel/node'
import {
  createAppointmentRequestSchema,
  reorderAppointmentsRequestSchema,
  reorderAppointmentsResponseSchema,
  updateAppointmentRequestSchema,
} from '../../../../../contracts/appointments/appointment-api.schema.js'
import { createAppointmentRoutes } from '../../../../../server/modules/appointments/appointment.routes.js'
import { AppointmentService, type AppointmentSheetDbRow } from '../../../../../server/modules/appointments/appointment.service.js'
import { ApiGateway } from '../../../../../server/shared/http/api-gateway.js'
import { SheetRepository } from '../../../../../server/shared/repositories/sheet.repository.js'
import type { SheetsApiValue, SheetsApiValueRange } from '../../../../../server/shared/repositories/sheets-api.client.js'
import { appointmentsDbContract, appointmentsRowSchema } from '../../../../../server/sheets/Appointments/Appointments.db-contract.js'
import { appointmentCreateFixtures } from './appointment-write.fixtures.js'

const appointmentDate = '2026-04-02'
const timeSlot = '10:00-12:00'
const otherSlot = '13:00-15:00'
const orderedIds = ['APPT-b', 'APPT-a', 'APPT-c']
const request = { appointmentDate, timeSlot, movedId: orderedIds[1], orderedIds, updatedBy: 'spoofed' }
assert.deepEqual(reorderAppointmentsRequestSchema.parse(request), request)
const maxIds = Array.from({ length: 200 }, (_, index) => `APPT-${index}`)
assert.ok(reorderAppointmentsRequestSchema.safeParse({ ...request, movedId: maxIds[0], orderedIds: maxIds }).success)
for (const invalid of [
  { orderedIds: [] },
  { orderedIds: [...maxIds, request.movedId] },
  { orderedIds: [request.movedId, ` ${request.movedId} `] },
  { orderedIds: [request.movedId, ' '] },
  { orderedIds: [orderedIds[0]] },
  { movedId: ' ' },
  { appointmentDate: '2026-02-30' },
  { timeSlot: '12:00-13:00' },
  { updatedBy: ' ' },
]) {
  assert.equal(reorderAppointmentsRequestSchema.safeParse({ ...request, ...invalid }).success, false)
}
assert.equal(Object.hasOwn(createAppointmentRequestSchema.parse({
  ...appointmentCreateFixtures[0]!.frontendRequest, routeOrder: 10,
}), 'routeOrder'), false)
assert.equal(Object.hasOwn(updateAppointmentRequestSchema.parse({
  status: 'IN_TRANSIT', updatedBy: 'driver', routeOrder: 10,
}), 'routeOrder'), false)
assert.equal(updateAppointmentRequestSchema.safeParse({ routeOrder: 10, updatedBy: 'driver' }).success, false)

const headers = Object.keys(appointmentsRowSchema.shape)
const columnLetters = headers.map((_, index) => String.fromCharCode(65 + index))
const batchWrites: SheetsApiValueRange[][] = []
const rowReads: string[] = []
let writeStatus = 200
const rows: SheetsApiValue[][] = []
for (const [index, id] of ['APPT-a', 'APPT-b', 'APPT-c', 'APPT-d'].entries()) {
  const row = [...appointmentCreateFixtures[0]!.expectedRow]
  row[0] = id
  row[5] = ['IN_TRANSIT', 'COMPLETED', 'NO_SHOW', 'PENDING'][index]!
  row[18] = index + 1
  rows.push(row)
}
rows[3]![4] = otherSlot

process.env.APPOINTMENTS_SPREADSHEET_ID = 'appointment-route-order-dry'
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input))
  const path = decodeURIComponent(url.pathname)
  if (path.endsWith('/gviz/tq')) {
    const query = url.searchParams.get('tq')!
    rowReads.push(query)
    const selected = /^select (.*?)\s+where\s+/.exec(query)![1]!
    const columns = selected === '*' ? columnLetters : selected.split(', ')
    const ids = [...query.matchAll(/A = '([^']+)'/g)].map(match => match[1])
    assert.ok(ids.length > 0)
    return new Response(JSON.stringify({ status: 'ok', table: {
      cols: columns.map(id => ({ id })),
      rows: rows.filter(row => ids.includes(String(row[0]))).map(row => ({
        c: columns.map(column => {
          const value = row[columnLetters.indexOf(column)]
          return { v: column === 'D' && value === appointmentDate ? 'Date(2026,3,2)' : value }
        }),
      })),
    } }))
  }
  if (path.endsWith('/values/Appointments!1:1')) return Response.json({ values: [headers] })
  if (path.endsWith('/values/Appointments!A:A')) {
    return Response.json({ values: [[headers[0]], ...rows.map(row => [row[0]])] })
  }
  if (path.endsWith('/values:batchUpdate') && init?.method === 'POST') {
    const { data } = JSON.parse(String(init.body)) as { data: SheetsApiValueRange[] }
    batchWrites.push(data)
    if (writeStatus !== 200) return new Response('Test write failure', { status: writeStatus })
    for (const { range, values } of data) {
      const [, column, rowNumber] = /^Appointments!([A-S])(\d+):/.exec(range)!
      const value = values[0]![0]
      if (value != null) rows[Number(rowNumber) - 2]![columnLetters.indexOf(column!)] = value
    }
    return Response.json({ responses: data.map(() => ({})) })
  }
  if (path.endsWith('/values:batchGet')) {
    return Response.json({
      valueRanges: url.searchParams.getAll('ranges').map(range => ({
        range, values: [rows[Number(/^Appointments!A(\d+):S\d+$/.exec(range)![1]) - 2]],
      })),
    })
  }
  const range = /\/values\/Appointments!A(\d+):S\d+$/.exec(path)
  if (range) return Response.json({ values: [rows[Number(range[1]) - 2]] })
  return assert.fail(`Unexpected Sheets request ${init?.method} ${path}`)
}

const repository = new SheetRepository<AppointmentSheetDbRow>({
  contract: appointmentsDbContract,
  sheetsApiClientOptions: { accessTokenProvider: async () => 'dry-token' },
  now: () => new Date('2026-04-01T03:00:00Z'),
})
const service = new AppointmentService({ repository })
const routes = createAppointmentRoutes(service)
const gateway = new ApiGateway({ appointments: async () => routes }, async () => ({
  staffId: 'driver', role: 'delivery', email: 'driver@example.test', name: 'Driver', departments: [],
}))

function patch(path: string, body: unknown) {
  return gateway.handleRequest({ method: 'PATCH', url: `/api/appointments/${path}`, headers: {}, body } as VercelRequest)
}

function assertOrder(result: Awaited<ReturnType<typeof patch>>, ids: string[], slot: string) {
  assert.equal(result.status, 200, JSON.stringify(result.body))
  const { data } = result.body as { data: unknown }
  assert.deepEqual(reorderAppointmentsResponseSchema.parse(data), {
    items: ids.map((appointmentId, index) => ({ appointmentId, timeSlot: slot, routeOrder: index + 1 })),
  })
}

assertOrder(await patch('route-order', request), orderedIds, timeSlot)
assert.equal(rowReads.length, 1)
assert.equal(rowReads[0], "select A, D, E, F, P, S\nwhere A = 'APPT-b' or A = 'APPT-a' or A = 'APPT-c'")
assert.equal(batchWrites.length, 1)
assert.deepEqual(batchWrites[0], [
  { range: 'Appointments!N3:N3', values: [['driver']] },
  { range: 'Appointments!S3:S3', values: [[1]] },
  { range: 'Appointments!L3:L3', values: [['2026-04-01 10:00:00']] },
  { range: 'Appointments!N2:N2', values: [['driver']] },
  { range: 'Appointments!S2:S2', values: [[2]] },
  { range: 'Appointments!L2:L2', values: [['2026-04-01 10:00:00']] },
])
assertOrder(await patch('route-order', request), orderedIds, timeSlot)
assert.equal(batchWrites.length, 1, 'A no-op does not write')

const destinationIds = ['APPT-d', 'APPT-a']
assertOrder(await patch('route-order', {
  ...request, timeSlot: otherSlot, orderedIds: destinationIds,
}), destinationIds, otherSlot)
assert.equal(batchWrites.length, 2)
assert.deepEqual(batchWrites[1]!.map(({ range }) => range), [
  'Appointments!N5:N5', 'Appointments!S5:S5', 'Appointments!L5:L5',
  'Appointments!N2:N2', 'Appointments!E2:E2', 'Appointments!L2:L2',
])
assert.deepEqual(rows.map(row => [row[4], row[5], row[18]]), [
  [otherSlot, 'IN_TRANSIT', 2], [timeSlot, 'COMPLETED', 1], [timeSlot, 'NO_SHOW', 3], [otherSlot, 'PENDING', 1],
])

for (const [payload, status, message] of [
  [{ ...request, appointmentDate: '2026-04-03' }, 409, /refresh/i],
  [{ ...request, timeSlot: otherSlot }, 409, /refresh/i],
  [{ ...request, movedId: 'APPT-b', orderedIds: ['APPT-b'] }, 400, /finished/i],
  [{ ...request, movedId: 'APPT-c', orderedIds: ['APPT-c'] }, 400, /finished/i],
  [{ ...request, orderedIds: ['APPT-a', 'missing'] }, 404, /missing/],
] as const) {
  const result = await patch('route-order', payload)
  assert.equal(result.status, status)
  assert.match(JSON.stringify(result.body), message)
}
rows[2]![5] = 'CANCELLED'
assert.equal((await patch('route-order', { ...request, movedId: 'APPT-c', orderedIds: ['APPT-c'] })).status, 400)
rows[2]![15] = '2026-04-01 10:00:00'
assert.equal((await patch('route-order', { ...request, orderedIds: ['APPT-a', 'APPT-c'] })).status, 404)
assert.equal(batchWrites.length, 2)

for (const [status, certainty] of [[400, 'rejected'], [503, 'unknown']] as const) {
  writeStatus = status
  const result = await patch('route-order', { ...request, timeSlot: otherSlot, orderedIds: ['APPT-a'] })
  assert.equal(result.status, 500)
  assert.deepEqual((result.body as { error: { details: unknown } }).error.details, { certainty })
}
writeStatus = 200

const unchanged = await patch('APPT-a', { status: 'CONFIRMED', routeOrder: 99 })
assert.equal(unchanged.status, 200)
assert.equal(rows[0]![18], 2)
assert.ok(batchWrites.at(-1)!.every(({ range }) => range !== 'Appointments!S2:S2'))
assert.equal((unchanged.body as { data: { routeOrder: number | null } }).data.routeOrder, 2)

const sameSchedule = await patch('APPT-a', { appointmentDate, timeSlot: otherSlot })
assert.equal(sameSchedule.status, 200)
assert.equal(rows[0]![18], 2)
assert.ok(batchWrites.at(-1)!.every(({ range }) => range !== 'Appointments!S2:S2'))

for (const patchBody of [{ timeSlot }, { appointmentDate: '2026-04-03' }]) {
  rows[0]![18] = 2
  const result = await patch('APPT-a', patchBody)
  assert.equal(result.status, 200)
  assert.deepEqual(batchWrites.at(-1)!.find(({ range }) => range === 'Appointments!S2:S2'),
    { range: 'Appointments!S2:S2', values: [['']] })
  assert.equal(rows[0]![18], '')
  assert.equal((result.body as { data: { routeOrder: number | null } }).data.routeOrder, null)
}

console.log('Appointment route-order schema, gateway, and Sheets write dry tests passed')
