import assert from 'node:assert/strict'
import * as appointmentApi from '../../../../../contracts/appointments/appointment-api.schema.js'

type EnumWithOptions = { options: readonly string[] }

const hasEnumOptions = (value: unknown): value is EnumWithOptions =>
  typeof value === 'object' &&
  value !== null &&
  'options' in value &&
  Array.isArray((value as { options?: unknown }).options)

const isWritableTypeExport = (
  entry: [string, unknown],
): entry is [string, EnumWithOptions] => {
  const [exportName, value] = entry
  return (
    exportName !== 'appointmentTypeSchema' &&
    hasEnumOptions(value) &&
    value.options.length === 2 &&
    value.options[0] === 'PICKUP' &&
    value.options[1] === 'DELIVERY'
  )
}

const exportedAppointmentSchemas: [string, unknown][] = Object.entries(appointmentApi)
const writableTypeExports = exportedAppointmentSchemas.filter(isWritableTypeExport)

assert.equal(
  writableTypeExports.length,
  1,
  'the writable appointment type enum must be one separate exported value',
)
const writableAppointmentTypeSchema = writableTypeExports[0]?.[1]
if (!writableAppointmentTypeSchema) {
  throw new Error('writable appointment type enum export is missing')
}

const {
  appointmentTypeSchema,
  vehicleSchema,
  appointmentDetailResponseSchema,
  createAppointmentRequestSchema,
  updateAppointmentRequestSchema,
} = appointmentApi

const createAppointmentObjectSchema = createAppointmentRequestSchema.innerType()

assert.deepEqual(vehicleSchema.options, ['VAN', 'MOTORCYCLE'])
assert.deepEqual(createAppointmentObjectSchema.partial().parse({ vehicle: 'VAN' }), {
  vehicle: 'VAN',
})
assert.deepEqual(createAppointmentObjectSchema.partial().parse({ vehicle: 'MOTORCYCLE' }), {
  vehicle: 'MOTORCYCLE',
})
assert.deepEqual(createAppointmentObjectSchema.partial().parse({ vehicle: null }), { vehicle: null })
assert.deepEqual(createAppointmentObjectSchema.partial().parse({}), {})
assert.deepEqual(createAppointmentObjectSchema.partial().parse({ location: '' }), { location: '' })
assert.throws(() => createAppointmentObjectSchema.partial().parse({ address: '' }))
assert.throws(() => createAppointmentObjectSchema.partial().parse({ vehicle: 'CAR' }))
assert.deepEqual(updateAppointmentRequestSchema.parse({ vehicle: null, updatedBy: 'tester' }), {
  vehicle: null,
  updatedBy: 'tester',
})
assert.deepEqual(updateAppointmentRequestSchema.parse({ vehicle: 'VAN', updatedBy: 'tester' }), {
  vehicle: 'VAN',
  updatedBy: 'tester',
})

assert.deepEqual(appointmentTypeSchema.options, [
  'PICKUP',
  'DELIVERY',
  'PICKUP_DELIVERY',
])
assert.deepEqual(writableAppointmentTypeSchema.options, ['PICKUP', 'DELIVERY'])
assert.notEqual(writableAppointmentTypeSchema, appointmentTypeSchema)

assert.equal(
  createAppointmentObjectSchema.shape.appointmentType,
  writableAppointmentTypeSchema,
)
const updateAppointmentObjectSchema = updateAppointmentRequestSchema.innerType().innerType()
assert.equal(updateAppointmentObjectSchema.shape.appointmentType.isOptional(), true)
assert.equal(
  updateAppointmentObjectSchema.shape.appointmentType.unwrap(),
  writableAppointmentTypeSchema,
)
assert.equal(
  appointmentDetailResponseSchema.shape.appointmentType,
  appointmentTypeSchema,
)

assert.deepEqual(
  createAppointmentObjectSchema.partial().parse({ appointmentType: 'PICKUP' }),
  { appointmentType: 'PICKUP' },
)
assert.deepEqual(
  createAppointmentObjectSchema.partial().parse({ appointmentType: 'DELIVERY' }),
  { appointmentType: 'DELIVERY' },
)
assert.throws(() =>
  createAppointmentObjectSchema.partial().parse({ appointmentType: 'PICKUP_DELIVERY' }),
)
assert.throws(() =>
  createAppointmentObjectSchema.partial().parse({ appointmentType: 'ROUND' }),
)

assert.deepEqual(
  updateAppointmentRequestSchema.parse({ appointmentType: 'DELIVERY', updatedBy: 'tester' }),
  { appointmentType: 'DELIVERY', updatedBy: 'tester' },
)
assert.deepEqual(
  updateAppointmentRequestSchema.parse({ notes: null, updatedBy: 'tester' }),
  { notes: null, updatedBy: 'tester' },
)
assert.throws(() =>
  updateAppointmentRequestSchema.parse({ appointmentType: 'PICKUP_DELIVERY', updatedBy: 'tester' }),
)
assert.throws(() =>
  updateAppointmentRequestSchema.parse({ appointmentType: 'ROUND', updatedBy: 'tester' }),
)

for (const appointmentType of ['PICKUP_DELIVERY', 'PICKUP', 'DELIVERY'] as const) {
  assert.deepEqual(
    appointmentDetailResponseSchema.partial().parse({ appointmentType }),
    { appointmentType },
  )
}

const create = {
  customerId: 'C1', customerName: 'Customer', customerCode: '001', phone: '021234567', address: 'Address',
  location: '', appointmentType: 'DELIVERY', appointmentDate: '2026-12-03', timeSlot: '10:00-12:00', createdBy: 'admin',
}
for (const parse of [
  (links: object) => createAppointmentRequestSchema.parse({ ...create, ...links }),
  (links: object) => updateAppointmentRequestSchema.parse({ updatedBy: 'admin', ...links }),
]) {
  assert.deepEqual(parse({ deliveryOrderIds: [' b ', 'a', 'b'] }).deliveryOrderIds, ['b', 'a'])
  assert.equal(parse({ deliveryOrderId: ' a ', deliveryOrderIds: ['a', ' a '] }).deliveryOrderId, 'a')
  assert.equal(parse({ deliveryOrderId: ' ', deliveryOrderIds: null }).deliveryOrderId, '')
  for (const links of [
    { deliveryOrderId: 'a,b' }, { deliveryOrderIds: ['a,b'] }, { deliveryOrderIds: [' '] },
    { deliveryOrderId: 'a', deliveryOrderIds: ['b'] }, { deliveryOrderId: 'a', deliveryOrderIds: ['a', 'b'] },
    { deliveryOrderId: null, deliveryOrderIds: ['a'] }, { deliveryOrderId: 'a', deliveryOrderIds: [] },
  ]) {
    assert.throws(() => parse(links))
  }
}
assert.throws(() => updateAppointmentRequestSchema.parse({ updatedBy: 'admin' }), /At least one updatable field/)

console.log('appointment-api.schema.dry-test: OK')
