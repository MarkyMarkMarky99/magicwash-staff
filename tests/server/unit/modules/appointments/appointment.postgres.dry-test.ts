import assert from 'node:assert/strict'
import { AppointmentService } from '../../../../../server/modules/appointments/appointment.service.js'
import { createAppointmentsRepository } from '../../../../../server/sheets/Appointments/Appointments.repository.js'
import { PostgresRepository } from '../../../../../server/shared/repositories/postgres/postgres.repository.js'
import { SheetRepository } from '../../../../../server/shared/repositories/sheet.repository.js'
import { normalizeSheetDate } from '../../../../../shared/utils/bangkok-datetime.js'
import { ApiError } from '../../../../../server/shared/http/api-error.js'
import { postgresFixture } from '../../shared/repositories/postgres-test-helper.js'

process.env.APPOINTMENTS_SPREADSHEET_ID ??= 'synthetic-sheet'

async function run() {
  const { db, repository } = await postgresFixture()
  try {
    let next = 0
    const service = new AppointmentService({ repository, generateAppointmentId: () => `APPT-${++next}` })
    const input = {
      customerId: 'CUS-1', customerName: "คุณ O'Brien", customerCode: 'A1', phone: '0812345678',
      address: '1 ถนนสุขุมวิท', location: '', appointmentType: 'PICKUP', appointmentDate: '2026-04-01',
      timeSlot: '10:00-12:00', notes: 'ฝากไว้ที่ป้อม', createdBy: 'staff',
    }
    const created = await service.create(input)
    await service.create({ ...input, customerId: 'CUS-2' })
    await service.create({ ...input, customerId: 'CUS-3', timeSlot: '13:00-15:00' })
    await service.create({ ...input, customerId: 'CUS-4', appointmentDate: '2026-04-02' })

    const detail = await service.getById('APPT-1')
    assert.equal(created.appointmentId, 'APPT-1')
    for (const row of [created, detail]) {
      assert.equal(row.status, 'CONFIRMED')
      assert.equal(normalizeSheetDate(row.appointmentDate), '2026-04-01')
      assert.equal(row.customerName, input.customerName)
      assert.equal(row.phone, input.phone)
      assert.equal(row.notes, input.notes)
    }
    assert.deepEqual(new Set((await service.list({ appointmentDate: '2026-04-01' })).items.map((row) => row.appointmentId)),
      new Set(['APPT-1', 'APPT-2', 'APPT-3']))
    assert.deepEqual((await service.list({ customerId: 'CUS-4' })).items.map((row) => row.appointmentId), ['APPT-4'])
    assert.equal((await service.list({ keyword: 'ป้อม', perPage: 2 })).items.length, 2)

    await service.reorder({
      appointmentDate: '2026-04-01', timeSlot: '10:00-12:00', movedId: 'APPT-3',
      orderedIds: ['APPT-3', 'APPT-2', 'APPT-1'], updatedBy: 'staff',
    })
    const moved = await service.getById('APPT-3')
    assert.equal(moved.timeSlot, '10:00-12:00')
    assert.equal(moved.routeOrder, 1)
    assert.equal(moved.status, 'CONFIRMED')
    assert.equal((await service.getById('APPT-1')).routeOrder, 3)

    const rescheduled = await service.update('APPT-3', { appointmentDate: '2026-04-05', notes: null, updatedBy: 'staff' })
    assert.equal(rescheduled.appointmentDate, '2026-04-05')
    const stored = await service.getById('APPT-3')
    assert.equal(stored.appointmentDate, 'Date(2026,3,5)')
    assert.equal(stored.routeOrder, null)
    assert.equal(stored.notes, null)

    const duplicate = new AppointmentService({ repository, generateAppointmentId: () => 'APPT-1' })
    await assert.rejects(duplicate.create(input), (error) =>
      error instanceof ApiError && JSON.stringify(error).includes('rejected'))
    await assert.rejects(service.getById('missing'), ApiError)

    assert.ok(createAppointmentsRepository(undefined) instanceof SheetRepository)
    assert.ok(createAppointmentsRepository('sheet') instanceof SheetRepository)
    assert.ok(createAppointmentsRepository('supabase') instanceof PostgresRepository)
    assert.throws(() => createAppointmentsRepository('Supabse'), /APPOINTMENTS_STORE/)
    console.log('passed - appointment service on Postgres and store selection')
  } finally {
    await db.close()
  }
}

run().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
