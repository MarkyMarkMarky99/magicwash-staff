import assert from 'node:assert/strict'
import { AppointmentSheetSync } from '../../../../../server/modules/appointments/appointment-sheet-sync.js'
import type { Patch } from '../../../../../server/shared/repositories/table-repository.js'
import { postgresFixture, type Appointment } from '../../shared/repositories/postgres-test-helper.js'

type Row = Partial<Appointment>

function fakeSheet(rows: Row[], stale: Row[] = rows) {
  const appended: Row[] = []
  const updated: { keyValue: string; patch: Patch<Appointment> }[] = []
  const batches: number[] = []
  return {
    appended, updated, batches,
    read: async () => stale,
    readFresh: async () => rows,
    append: async (row: Row) => { appended.push(row); return row as Appointment },
    updateMany: async (input: readonly { keyValue: string; patch: Patch<Appointment> }[]) => {
      updated.push(...input)
      batches.push(input.length)
      return []
    },
  }
}

const line: Row = {
  AppointmentID: 'APPT-line', CustomerID: 'c', AppointmentType: 'PICKUP', AppointmentDate: 'Date(2027,0,5)',
  TimeSlot: '10:00-12:00', Status: 'PENDING', Notes: null, CreatedAt: 'Date(2027,0,2,9,30,0)', CreatedBy: 'liff',
}
const original = console.error
console.error = () => {}

{
  const { repository, db } = await postgresFixture()
  const sheet = fakeSheet([line, { ...line, AppointmentID: 'APPT-bad', AppointmentDate: '2027-99-99' }])
  const sync = new AppointmentSheetSync({ store: () => 'supabase', table: () => repository, sheet: () => sheet })
  assert.deepEqual(await sync.run(), { imported: 1, updated: 0, appended: 0, failed: ['APPT-bad'] })
  const [saved] = await repository.readByKeys(['APPT-line'])
  assert.equal(saved!.AppointmentDate, 'Date(2027,0,5)')
  assert.equal(saved!.CreatedAt, 'Date(2027,0,2,9,30,0)')
  assert.equal(saved!.CreatedBy, 'liff')
  assert.deepEqual(await sync.run(), { imported: 0, updated: 1, appended: 0, failed: ['APPT-bad'] })
  assert.deepEqual(sheet.updated[0]!.patch, { UpdatedAt: '2026-04-01 00:00:00' })

  await repository.update('APPT-line', { Status: 'CANCELLED', AppointmentDate: '2027-01-06', CreatedBy: '', RouteOrder: 2 })
  await repository.append({ AppointmentID: 'APPT-new', CustomerID: 'c', AppointmentDate: '2027-01-07' })
  await repository.append({ AppointmentID: 'APPT-lagging', CustomerID: 'c' })
  const lagging = fakeSheet([line, { AppointmentID: 'APPT-lagging' }], [line])
  const second = new AppointmentSheetSync({ store: () => 'supabase', table: () => repository, sheet: () => lagging })
  assert.deepEqual(await second.run(), { imported: 0, updated: 1, appended: 1, failed: [] })
  assert.deepEqual(lagging.updated, [{
    keyValue: 'APPT-line',
    patch: { Status: 'CANCELLED', AppointmentDate: '2027-01-06', CreatedBy: '', RouteOrder: 2, UpdatedAt: '2026-04-01 00:00:00' },
  }])
  assert.equal(lagging.appended.length, 1)
  assert.equal(lagging.appended[0]!.AppointmentID, 'APPT-new')
  assert.equal(lagging.appended[0]!.AppointmentDate, '2027-01-07')
  await db.close()
}

{
  const rows = Array.from({ length: 60 }, (_, index) => ({ ...line, AppointmentID: `APPT-${index}` }))
  const copies = rows.map((row) => ({ ...row, CreatedAt: 'Date(2027,0,2,9,30,1)', UpdatedAt: 'Date(2027,0,2,10,0,0)' }))
  const sheet = fakeSheet(copies)
  const sync = new AppointmentSheetSync({
    store: () => 'supabase', sheet: () => sheet, table: () => ({ read: async () => rows, append: async () => assert.fail('write') }),
  })
  assert.equal((await sync.run()).updated, 60)
  assert.deepEqual(sheet.batches, [25, 25, 10])
  assert.deepEqual(sheet.updated[0]!.patch, { UpdatedAt: '' })
}

{
  const untouched = { read: async () => assert.fail('read'), append: async () => assert.fail('write') }
  const off = new AppointmentSheetSync({ store: () => 'sheet', table: () => untouched, sheet: () => assert.fail('sheet') })
  await assert.rejects(off.run(), /still stored in the sheet/)
}

{
  const many = Array.from({ length: 51 }, (_, index) => ({ ...line, AppointmentID: `APPT-${index}` }))
  const sync = new AppointmentSheetSync({
    store: () => 'supabase', sheet: () => fakeSheet(many),
    table: () => ({ read: async () => [], append: async () => assert.fail('write') }),
  })
  await assert.rejects(sync.run(), /Refusing to import 51/)
}
console.error = original
console.log('appointment sheet sync passed')
