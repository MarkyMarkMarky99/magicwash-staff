import assert from 'node:assert/strict'
import { appointmentsDbContract } from '../../../../../server/sheets/Appointments/Appointments.db-contract.js'
import { SheetRepository } from '../../../../../server/shared/repositories/sheet.repository.js'
import { buildSheetHeaderMap } from '../../../../../server/shared/repositories/sheet-header-map.js'
import type { SheetsApiClient, SheetsApiValue } from '../../../../../server/shared/repositories/sheets-api.client.js'
import type { TableRepository } from '../../../../../server/shared/repositories/table-repository.js'
import { DuplicatePrimaryKeyError, WriteRejectedError } from '../../../../../server/shared/repositories/write-errors.js'
import { now, postgresFixture, type Appointment } from './postgres-test-helper.js'

const columns = Object.keys(appointmentsDbContract.row.shape)
const letters = 'ABCDEFGHIJKLMNOPQRS'
const header = buildSheetHeaderMap(columns, columns, 'AppointmentID')

function sheetFixture() {
  const state: SheetsApiValue[][] = []
  let pendingRead: ((query: string) => Response) | undefined
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    assert.ok(pendingRead, 'Unexpected GViz request')
    return pendingRead(new URL(String(url)).searchParams.get('tq')!)
  }
  const readRange = (range: string) => {
    const row = Number(/^[A-Z]+(\d+):/.exec(range)?.[1])
    const values = state[row - 2].slice()
    while (values.at(-1) === '') values.pop()
    return [values]
  }
  const methods = {
    appendRows: async (rows) => {
      if (!rows.length) throw new WriteRejectedError('APPEND', 'Empty append')
      state.push(...rows.map((row) => [...row]))
      return { updates: { updatedRows: rows.length, updatedData: { values: rows } } }
    },
    readColumn: async () => [['AppointmentID'], ...state.map(([key]) => [key])],
    updateCells: async (ranges) => {
      if (!ranges.length) throw new WriteRejectedError('UPDATE', 'Empty ranges')
      for (const { range, values } of ranges) {
        const [, column, row] = /!([A-Z])(\d+):/.exec(range)!
        state[Number(row) - 2][letters.indexOf(column)] = values[0][0]
      }
      return { responses: [] }
    },
    readRange: async (range) => readRange(range),
    readRanges: async (ranges) => ranges.map(readRange),
  } satisfies Pick<SheetsApiClient, 'appendRows' | 'readColumn' | 'updateCells' | 'readRange' | 'readRanges'>
  const repository = new SheetRepository<Appointment>({
    contract: appointmentsDbContract,
    sheetsApiClient: methods as unknown as SheetsApiClient,
    sheetHeaderMapLoader: { load: async () => header },
    now,
  })
  const response = (fields: string, rows: readonly (readonly SheetsApiValue[])[]) => new Response(JSON.stringify({
    status: 'ok',
    table: {
      cols: fields.split('').map((id) => ({ id })),
      rows: rows.map((row) => ({ c: row.map((v) => v === null ? null : { v }) })),
    },
  }))
  return {
    repository,
    response,
    mockRead(query: string | RegExp, fields: string, rows: readonly (readonly SheetsApiValue[])[]) {
      pendingRead = (actual) => {
        pendingRead = undefined
        if (typeof query === 'string') assert.equal(actual, query)
        else assert.match(actual, query)
        return response(fields, rows)
      }
    },
    readWith(handler: (query: string) => Response) { pendingRead = handler },
    clearMock() { pendingRead = undefined },
    close() {
      globalThis.fetch = originalFetch
      assert.equal(pendingRead, undefined)
    },
  }
}

async function shared(repository: TableRepository<Appointment>, sheet?: ReturnType<typeof sheetFixture>) {
  assert.deepEqual(await repository.readByKeys([]), [])

  const notes = 'Thai %_\\ ซักผ้า'
  const address = '{"zip":"000123"}'
  const appended = await repository.append({
    AppointmentID: 'b', AppointmentDate: '2026-04-01', Notes: notes, Address: address, CustomerID: '000123',
  })
  assert.equal(appended.TimeSlot, '')
  assert.equal(appended.AppointmentDate, '2026-04-01')
  assert.equal(appended.CreatedAt, '2026-04-01 00:00:00')
  assert.equal(appended.UpdatedAt, '2026-04-01 00:00:00')
  assert.equal(appended.CustomerID, '000123')
  assert.equal(appended.Address, address)
  await repository.batchAppend([
    { AppointmentID: 'c', Notes: 'Thai %_\\', Status: 'PENDING', RouteOrder: 10 },
    { AppointmentID: 'a', Notes: 'thai %_\\', RouteOrder: 2, Status: 'legacy' as Appointment['Status'] },
  ])
  await assert.rejects(repository.batchAppend([]), WriteRejectedError)
  await assert.rejects(repository.batchAppend([{ AppointmentID: 'new' }, { AppointmentID: ' new ' }]), DuplicatePrimaryKeyError)

  sheet?.mockRead("select D, E, J, K\nwhere A = 'b' or A = 'missing'", 'DEJK', [
    ['Date(2026,3,1)', null, notes, 'Date(2026,3,1,0,0,0)'],
  ])
  assert.deepEqual(await repository.readByKeys(['b', 'missing', 'b'], ['AppointmentDate', 'TimeSlot', 'Notes', 'CreatedAt']), [{
    AppointmentDate: 'Date(2026,3,1)', TimeSlot: null, Notes: notes, CreatedAt: 'Date(2026,3,1,0,0,0)',
  }])
  sheet?.mockRead("select A\nwhere J contains 'Thai %_\\'\norder by S asc", 'A', [['b'], ['c']])
  assert.deepEqual(await repository.read({
    where: { CustomerID: '', RouteOrder: null, Address: undefined },
    select: ['AppointmentID'], search: { fields: ['Notes'], keyword: "Th'ai %_\\" },
    sort: { field: 'RouteOrder', order: 'asc' },
  }), [{ AppointmentID: 'b' }, { AppointmentID: 'c' }])
  sheet?.mockRead("select A, F\nwhere B = '000123' and A = 'b'", 'AF', [['b', null]])
  assert.deepEqual(await repository.read({
    id: 'b', where: { CustomerID: "00'0123", AppointmentID: 'a' }, select: ['AppointmentID', 'Status'],
  }), [{ AppointmentID: 'b', Status: null }])
  await assert.rejects(repository.read({ select: ['missing'] }), /column/i)

  const explicitAudit = '2026-04-02 03:04:05'
  const updated = await repository.update('b', { AppointmentID: 'ignored', CustomerID: '', Address: null, Notes: undefined, UpdatedAt: explicitAudit })
  assert.equal(updated.AppointmentID, 'b')
  assert.equal(updated.AppointmentDate, '2026-04-01')
  assert.equal(updated.CustomerID, '')
  assert.equal(updated.Address, '')
  assert.equal(updated.Notes, '')
  assert.equal(updated.CreatedAt, '2026-04-01 00:00:00')
  assert.equal(updated.UpdatedAt, explicitAudit)
  assert.equal(updated.RouteOrder, null)
  for (const UpdatedAt of [null, '', '2026-04-01T00:00:00']) {
    await assert.rejects(repository.update('b', { UpdatedAt }), WriteRejectedError)
  }
  await assert.rejects(repository.update('missing', {}), WriteRejectedError)
  await assert.rejects(repository.updateMany([]), WriteRejectedError)
  await assert.rejects(repository.updateMany([{ keyValue: 'a', patch: {} }, { keyValue: ' a ', patch: {} }]), WriteRejectedError)
  await assert.rejects(repository.updateMany([
    { keyValue: 'a', patch: { Notes: 'never' } }, { keyValue: 'missing', patch: { Notes: 'never' } },
  ]), WriteRejectedError)
  const batch = await repository.updateMany([
    { keyValue: 'c', patch: { RouteOrder: 11 } }, { keyValue: 'a', patch: { RouteOrder: 3, UpdatedAt: undefined } },
  ])
  assert.deepEqual(batch.map((row) => [row.AppointmentID, row.RouteOrder, row.UpdatedAt]), [
    ['c', 11, '2026-04-01 00:00:00'], ['a', 3, '2026-04-01 00:00:00'],
  ])
  sheet?.mockRead("select F\nwhere A = 'a'", 'F', [['legacy']])
  assert.deepEqual(await repository.readByKeys(['a'], ['Status']), [{ Status: 'legacy' }])
  assert.equal(batch[1].Notes, 'thai %_\\')
  await assert.rejects(repository.delete('a', 'staff'), /not supported/)
}

async function run() {
  const originalSpreadsheetId = process.env.APPOINTMENTS_SPREADSHEET_ID
  process.env.APPOINTMENTS_SPREADSHEET_ID = 'synthetic-sheet'
  const sheet = sheetFixture()
  try {
    await shared(sheet.repository, sheet)
    console.log('ok - shared contract against SheetRepository')
    const keys = Array.from({ length: 350 }, (_, index) => `ซัก-%_\\-${index}`)
    const calls: string[] = []
    sheet.readWith((query) => {
      calls.push(query)
      assert.ok(encodeURIComponent(query).length <= 6_000)
      if (query.includes("A = 'ซัก-%_\\-0'")) return sheet.response('J', [['first'], ['duplicate sheet row']])
      return sheet.response('J', [])
    })
    assert.deepEqual(await sheet.repository.readByKeys([...keys, keys[0]], ['Notes']), [
      { Notes: 'first' }, { Notes: 'duplicate sheet row' },
    ])
    assert.ok(calls.length > 1)
    assert.equal(calls.flatMap((query) => query.match(/A = /g) ?? []).length, keys.length)
    sheet.clearMock()
    console.log('ok - GViz key chunking preserves duplicate rows and deduplicates requested keys')
  } finally {
    sheet.close()
    if (originalSpreadsheetId === undefined) delete process.env.APPOINTMENTS_SPREADSHEET_ID
    else process.env.APPOINTMENTS_SPREADSHEET_ID = originalSpreadsheetId
  }

  const postgres = await postgresFixture()
  try {
    await shared(postgres.repository)
    console.log('ok - shared contract against PostgresRepository')
  } finally {
    await postgres.db.close()
  }
  console.log('passed - 3 table repository contract dry-test groups')
}

run().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
