import assert from 'node:assert/strict'
import { ApiError } from '../../../../../server/shared/http/api-error.js'
import type { ReadQueryDTO } from '../../../../../server/shared/dtos/read-query.dto.js'
import type { SheetRepositoryContract } from '../../../../../server/shared/repositories/sheet-repository.contract.js'
import {
  type AppointmentSheetDbRow,
  type AppointmentCreateInput,
  type AppointmentUpdateInput,
  AppointmentService,
} from '../../../../../server/modules/appointments/appointment.service.js'
import { appointmentsFieldMap } from '../../../../../server/modules/appointments/appointment.mapping.js'
import { createAppointmentTransformer } from '../../../../../server/modules/appointments/appointment.transformer.js'
import { formatBangkokTimestamp } from '../../../../../server/shared/utils/bangkok-timestamp.js'

class RecordingRepository implements Pick<SheetRepositoryContract<AppointmentSheetDbRow>, 'read' | 'append' | 'update'> {
  readRaw() { return assert.fail('Unexpected raw read') }
  queryBuilder() { return assert.fail('Unexpected query builder') }
  updateMany() { return assert.fail('Unexpected batch update') }

  readonly appendCalls: Record<string, unknown>[] = []
  readonly updateCalls: Array<{ id: string; data: Record<string, unknown> }> = []
  readonly readCalls: unknown[] = []
  row = responseRow('APPT-existing')

  async read(
    query?: ReadQueryDTO<Partial<AppointmentSheetDbRow>>,
  ): Promise<Array<Partial<AppointmentSheetDbRow>>> {
    this.readCalls.push(query)
    return [this.row]
  }

  async append(row: Partial<AppointmentSheetDbRow>): Promise<AppointmentSheetDbRow> {
    this.appendCalls.push(row as Record<string, unknown>)
    this.row = { ...this.row, ...row }
    return this.row
  }

  async update(id: string, data: Partial<AppointmentSheetDbRow>): Promise<AppointmentSheetDbRow> {
    this.updateCalls.push({ id, data: data as Record<string, unknown> })
    this.row = { ...this.row, ...data }
    return this.row
  }

}

function responseRow(appointmentId: string): AppointmentSheetDbRow {
  return {
    AppointmentID: appointmentId,
    CustomerID: 'CUST-1',
    AppointmentType: 'PICKUP',
    AppointmentDate: '2026-04-02',
    TimeSlot: '13:00-15:00',
    Status: 'CONFIRMED',
    Address: JSON.stringify({
      CustomerName: 'Somchai',
      CustomerLabel: 'WIX',
      Phone: '0812345678',
      Address: '12 ถนนสุขุมวิท',
      Location: 'Bangkok',
    }),
    PickupOrderID: null,
    DeliveryOrderID: null,
    Notes: null,
    CreatedAt: '2026-04-01 07:34:56',
    UpdatedAt: null,
    CreatedBy: null,
    UpdatedBy: null,
    ServiceTier: null,
    DeletedAt: null,
    DeletedBy: null,
    Vehicle: null,
    RouteOrder: null,
  }
}

const fixedNow = new Date('2026-04-01T00:34:56.000Z')

function createService(repository = new RecordingRepository()): {
  service: AppointmentService
  repository: RecordingRepository
} {
  return {
    service: new AppointmentService({
      repository,
      fieldMap: appointmentsFieldMap,
      transformer: createAppointmentTransformer(),
      generateAppointmentId: () => 'APPT-generated',
      workOrders: {
        async getHeader(id) {
          if (id === 'missing') throw ApiError.notFound()
          return {
            customerId: id === 'foreign' ? 'CUST-2' : 'CUST-1',
            status: id === 'cancelled' ? 'CANCELLED' : 'APPROVED',
          }
        },
        async update() { assert.fail('Unexpected order update') },
        async closeOpenTicketsForCompletedOrder() { assert.fail('Unexpected ticket update') },
      },
    }),
    repository,
  }
}

const createPayload: AppointmentCreateInput = {
  customerId: 'CUST-1',
  customerName: 'Somchai',
  customerCode: 'WIX',
  phone: '0812345678',
  address: '12 ถนนสุขุมวิท',
  location: 'Bangkok',
  appointmentType: 'PICKUP',
  appointmentDate: '2026-04-02',
  timeSlot: '13:00-15:00',
  createdBy: 'admin',
}

const tests: Array<{ name: string; run: () => Promise<void> | void }> = []
function test(name: string, run: () => Promise<void> | void): void {
  tests.push({ name, run })
}

test('formats a Date in the SheetLib Bangkok timestamp format', () => {
  assert.equal(formatBangkokTimestamp(fixedNow), '2026-04-01 07:34:56')
})

test('create validates once, enriches the command, maps it to DB fields, and leaves audit fields for the repository', async () => {
  const { service, repository } = createService()

  await service.create({ ...createPayload, appointmentId: 'client-controlled' })

  assert.deepEqual(repository.appendCalls, [
    {
      AppointmentID: 'APPT-generated',
      CustomerID: 'CUST-1',
      AppointmentType: 'PICKUP',
      AppointmentDate: '2026-04-02',
      TimeSlot: '13:00-15:00',
      Status: 'CONFIRMED',
      Address: JSON.stringify({
        CustomerName: 'Somchai',
        CustomerLabel: 'WIX',
        Phone: '0812345678',
        Address: '12 ถนนสุขุมวิท',
        Location: 'Bangkok',
      }),
      CreatedBy: 'admin',
      ServiceTier: 'STANDARD',
      Vehicle: null,
    },
  ])
  assert.equal('CreatedAt' in repository.appendCalls[0], false)
  assert.equal('UpdatedAt' in repository.appendCalls[0], false)
})

test('create ignores a client-supplied service tier because the backend owns it', async () => {
  const { service, repository } = createService()

  await service.create({ ...createPayload, serviceTier: 'PRIORITY' })

  assert.equal(repository.appendCalls[0].ServiceTier, 'STANDARD')
  assert.equal(repository.appendCalls[0].AppointmentID, 'APPT-generated')
  assert.equal(repository.appendCalls[0].Status, 'CONFIRMED')
})

test('create persists an explicit vehicle in column R', async () => {
  const { service, repository } = createService()

  await service.create({ ...createPayload, vehicle: 'MOTORCYCLE' })

  assert.equal(repository.appendCalls[0].Vehicle, 'MOTORCYCLE')
})

test('update checks that the row exists, maps the patch, and leaves UpdatedAt for the repository', async () => {
  const { service, repository } = createService()

  await service.update('  APPT-existing  ', { notes: 'โทรก่อน', updatedBy: 'admin' })

  assert.equal(repository.readCalls.length, 1)
  assert.deepEqual(repository.updateCalls, [
    {
      id: 'APPT-existing',
      data: {
        Notes: 'โทรก่อน',
        UpdatedBy: 'admin',
      },
    },
  ])
  assert.equal('UpdatedAt' in repository.updateCalls[0]!.data, false)
})

test('invalid public payload does not reach the repository', async () => {
  const { service, repository } = createService()

  await assert.rejects(() => service.create({ customerId: 'CUST-1' }))

  assert.equal(repository.appendCalls.length, 0)
})

test('delivery links round-trip through create, detail, list, and update', async () => {
  const { service, repository } = createService()
  const created = await service.create({ ...createPayload, appointmentType: 'DELIVERY', deliveryOrderId: ' a ' })
  assert.equal(created.deliveryOrderId, 'a')
  assert.deepEqual(created.deliveryOrderIds, ['a'])
  assert.equal(repository.row.DeliveryOrderID, 'a')

  const patch = { deliveryOrderIds: [' b ', 'a', 'b'], updatedBy: 'admin' }
  const updated = await service.update(created.appointmentId, patch)
  assert.deepEqual(repository.updateCalls.at(-1)?.data, { DeliveryOrderID: 'b,a', UpdatedBy: 'admin' })
  assert.equal(updated.deliveryOrderId, null)
  assert.deepEqual(updated.deliveryOrderIds, ['b', 'a'])
  repository.row.RouteOrder = 4
  const detail = await service.getById(created.appointmentId)
  assert.deepEqual(detail.deliveryOrderIds, ['b', 'a'])
  assert.equal(detail.routeOrder, 4)
  const [listed] = (await service.list({})).items
  assert.deepEqual(listed?.deliveryOrderIds, ['b', 'a'])
  assert.equal(listed?.routeOrder, 4)
  assert.equal(Object.hasOwn(listed!, 'deliveryOrderId'), false)

  const unchanged = await service.update(created.appointmentId, {
    notes: 'Keep links', deliveryOrderIds: undefined, updatedBy: 'admin',
  })
  assert.deepEqual(unchanged.deliveryOrderIds, ['b', 'a'])
  assert.deepEqual(repository.updateCalls.at(-1)?.data, { Notes: 'Keep links', UpdatedBy: 'admin' })

  for (const clear of [
    { deliveryOrderIds: [] }, { deliveryOrderIds: null }, { deliveryOrderId: null }, { deliveryOrderId: ' ' },
  ]) {
    await service.update(created.appointmentId, { deliveryOrderIds: ['a'], updatedBy: 'admin' })
    const cleared = await service.update(created.appointmentId, { ...clear, updatedBy: 'admin' })
    assert.deepEqual(repository.updateCalls.at(-1)?.data, { DeliveryOrderID: '', UpdatedBy: 'admin' })
    assert.equal(cleared.deliveryOrderId, null)
    assert.deepEqual(cleared.deliveryOrderIds, [])
  }

  const multiCreate = await service.create({
    ...createPayload, appointmentType: 'DELIVERY', deliveryOrderIds: [' a ', 'b', 'a'],
  })
  assert.deepEqual(multiCreate.deliveryOrderIds, ['a', 'b'])
  assert.equal(multiCreate.deliveryOrderId, null)
  assert.equal(repository.appendCalls.at(-1)?.DeliveryOrderID, 'a,b')
  assert.equal(Object.hasOwn(repository.appendCalls.at(-1)!, 'deliveryOrderIds'), false)
})

test('rejects invalid links before writes and protects multi-order rows from scalar edits', async () => {
  const { service, repository } = createService()
  repository.row = { ...repository.row, AppointmentType: 'PICKUP_DELIVERY', DeliveryOrderID: 'a,b' }
  const delivery = { ...createPayload, appointmentType: 'DELIVERY' }
  for (const [id, message] of [
    ['foreign', 'does not belong to the appointment customer'],
    ['missing', 'does not exist'],
    ['cancelled', 'is cancelled'],
  ]) {
    const reject = (error: unknown) => error instanceof ApiError && error.status === 400 && error.message.includes(message!)
    await assert.rejects(() => service.create({ ...delivery, deliveryOrderIds: ['a', id] }), reject)
    await assert.rejects(() => service.update('APPT-existing', { deliveryOrderIds: ['a', id], updatedBy: 'admin' }), reject)
  }
  await assert.rejects(() => service.create({ ...createPayload, deliveryOrderId: 'a' }), /Only delivery appointments/)
  await assert.rejects(() => service.update('APPT-existing', {
    appointmentType: 'PICKUP', deliveryOrderIds: ['a'], updatedBy: 'admin',
  }), /Only delivery appointments/)
  for (const deliveryOrderId of ['a', null, '']) {
    await assert.rejects(() => service.update('APPT-existing', { deliveryOrderId, updatedBy: 'admin' }),
      { name: 'ApiError', status: 400, message: /Use deliveryOrderIds/ })
  }
  assert.equal(repository.appendCalls.length, 0)
  assert.equal(repository.updateCalls.length, 0)
  const replaced = await service.update('APPT-existing', { deliveryOrderIds: ['b'], updatedBy: 'admin' })
  assert.deepEqual(replaced.deliveryOrderIds, ['b'])
})

async function main(): Promise<void> {
  for (const item of tests) {
    await item.run()
  }
  console.log(`${tests.length} appointment service dry tests passed`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
