import { z } from 'zod'
import { API_PAGINATION_DEFAULTS } from '../shared/api.schema.js'
import type { ModuleApiContract } from '../shared/module-api-contract.js'

/**
 * The appointments API ↔ frontend contract: request/query schemas, response
 * schemas, and the API-facing enums they share. Everything the client sends
 * or receives is declared here — the DB-side contract lives in
 * `server/sheets/Appointments/Appointments.db-contract.ts` and never crosses
 * the API boundary.
 */

// ── Domain value sets — readable data keeps the stored values, while writes
//    accept only the active subset. The DB contract declares its own stored
//    value set. No z.infer type exports in this file: types are inferred at
//    the point of use instead. ──
export const appointmentTypeSchema = z.enum(['PICKUP', 'DELIVERY', 'PICKUP_DELIVERY'])
export const appointmentWritableTypeSchema = z.enum(['PICKUP', 'DELIVERY'])
export const appointmentTimeSlotSchema = z.enum([
  '10:00-12:00',
  '13:00-15:00',
  '15:00-17:00',
  '18:00-20:00',
])
export const appointmentStatusSchema = z.enum([
  'PENDING',
  'CONFIRMED',
  'IN_TRANSIT',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
])
export const serviceTierSchema = z.enum(['PRIORITY', 'STANDARD', 'ECONOMY'])
export const vehicleSchema = z.enum(['VAN', 'MOTORCYCLE'])

/** Outcome certainty returned on an appointment create/update write failure. */
export const appointmentWriteFailureCertaintySchema = z.enum(['rejected', 'unknown'])

const hasNoComma = (id: string) => !id.includes(',')
const noCommaMessage = 'Delivery order IDs cannot contain a comma'
const deliveryOrderLinks = {
  deliveryOrderId: z.string().trim().refine(hasNoComma, noCommaMessage).nullish(),
  deliveryOrderIds: z.array(z.string().trim().min(1, 'Delivery order IDs cannot be blank')
    .refine(hasNoComma, noCommaMessage))
    .transform((ids) => [...new Set(ids)])
    .nullish(),
}

type DeliveryOrderLinks = {
  deliveryOrderId?: string | null
  deliveryOrderIds?: string[] | null
}

export function requestedDeliveryOrderIds(data: DeliveryOrderLinks): string[] | undefined {
  if (data.deliveryOrderIds !== undefined) return data.deliveryOrderIds ?? []
  if (data.deliveryOrderId !== undefined) return data.deliveryOrderId ? [data.deliveryOrderId] : []
}

function deliveryOrderLinksAgree(data: DeliveryOrderLinks): boolean {
  if (data.deliveryOrderId === undefined || data.deliveryOrderIds === undefined) return true
  const ids = data.deliveryOrderIds ?? []
  return data.deliveryOrderId ? ids.length === 1 && ids[0] === data.deliveryOrderId : ids.length === 0
}

const deliveryOrderConflict = { message: 'deliveryOrderId and deliveryOrderIds must describe the same links' }

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a valid YYYY-MM-DD date')

// ── Create: client sends business fields only; createdBy comes from the frontend ──
export const createAppointmentRequestSchema = z.object({
  customerId: z.string().min(1),
  customerName: z.string().trim().min(1),
  customerCode: z.string().trim().min(1),
  phone: z.string().trim().min(1),
  address: z.string().trim().min(1),
  location: z.string().trim(),
  appointmentType: appointmentWritableTypeSchema,
  appointmentDate: isoDateSchema,
  timeSlot: appointmentTimeSlotSchema,
  pickupOrderId: z.string().nullish(),
  ...deliveryOrderLinks,
  notes: z.string().nullish(),
  vehicle: vehicleSchema.nullish(),
  createdBy: z.string().min(1),
}).refine(deliveryOrderLinksAgree, deliveryOrderConflict)

// ── Update: every mutable field optional, updatedBy required, at least one change.
//    "At least one change" is derived from the data itself — any defined field other
//    than the updatedBy actor counts — so a new mutable field is covered automatically,
//    with no parallel list to keep in sync with the schema shape. ──
export const updateAppointmentRequestSchema = z
  .object({
    appointmentType: appointmentWritableTypeSchema.optional(),
    appointmentDate: isoDateSchema.optional(),
    timeSlot: appointmentTimeSlotSchema.optional(),
    status: appointmentStatusSchema.optional(),
    pickupOrderId: z.string().nullable().optional(),
    ...deliveryOrderLinks,
    notes: z.string().nullable().optional(),
    vehicle: vehicleSchema.nullable().optional(),
    updatedBy: z.string().min(1),
  })
  .refine(deliveryOrderLinksAgree, deliveryOrderConflict)
  .refine(
    (data) => Object.entries(data).some(([key, value]) => key !== 'updatedBy' && value !== undefined),
    { message: 'At least one updatable field is required' },
  )

export const reorderAppointmentsRequestSchema = z.object({
  appointmentDate: z.string().date(),
  timeSlot: appointmentTimeSlotSchema,
  movedId: z.string().trim().min(1),
  orderedIds: z.array(z.string().trim().min(1)).min(1).max(200)
    .refine((ids) => new Set(ids).size === ids.length, 'Appointment IDs must be unique'),
  updatedBy: z.string().trim().min(1),
}).refine(({ movedId, orderedIds }) => orderedIds.includes(movedId), {
  message: 'orderedIds must include movedId',
  path: ['orderedIds'],
})

export const reorderAppointmentsResponseSchema = z.object({
  items: z.array(z.object({
    appointmentId: z.string(),
    timeSlot: appointmentTimeSlotSchema,
    routeOrder: z.number().int().positive(),
  })),
})

// ── List query: validates/coerces/defaults the raw URL params in one pass.
//    Its inferred output — the AppointmentFilter the repository consumes — is
//    derived in appointment.module.ts, keeping this file to schema declarations. ──
export const appointmentSortFieldSchema = z.enum([
  'appointmentDate',
  'timeSlot',
  'status',
])

export const MAX_APPOINTMENTS_PER_PAGE = 5000

export const appointmentListQuerySchema = z.object({
  keyword: z.string().default(''),
  customerId: z.string().nullable().optional().default(null),
  appointmentDate: isoDateSchema.nullable().optional().default(null),
  status: appointmentStatusSchema.nullable().optional().default(null),
  page: z.coerce.number().int().positive().default(API_PAGINATION_DEFAULTS.page),
  perPage: z.coerce
    .number()
    .int()
    .positive()
    .max(MAX_APPOINTMENTS_PER_PAGE)
    .default(API_PAGINATION_DEFAULTS.perPage),
  sortBy: appointmentSortFieldSchema.default('appointmentDate'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
})

// ── Responses: the backend → frontend contract, following the invoices
//    list/detail split — list is the lightweight subset the list view needs,
//    detail is the full business record. Field names are the camelCase twins
//    of row columns and DRIVE the projection (key order = DTO key order);
//    the engine verifies at compile time that every field has a backing
//    column with an honest type. NOT runtime-validated on reads — legacy
//    sheet data is dirty by decision, so reads must not 500 on it.
//    Audit fields (createdAt/updatedAt/createdBy/updatedBy) stay behind the
//    API boundary — in neither response. ──

export const appointmentListResponseSchema = z.object({
  appointmentId: z.string(),
  customerId: z.string(),
  customerName: z.string().nullable(),
  customerCode: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  location: z.string().nullable(),
  appointmentType: appointmentTypeSchema,
  appointmentDate: z.string(),
  timeSlot: appointmentTimeSlotSchema,
  status: appointmentStatusSchema,
  notes: z.string().nullable(),
  vehicle: vehicleSchema.nullable(),
  routeOrder: z.number().nullable(),
  deliveryOrderIds: z.array(z.string()),
})

export const appointmentDetailResponseSchema = appointmentListResponseSchema.extend({
  pickupOrderId: z.string().nullable(),
  deliveryOrderId: z.string().nullable(),
  serviceTier: serviceTierSchema.nullable(),
})

export const appointmentCreateResponseSchema = appointmentDetailResponseSchema
export const appointmentUpdateResponseSchema = appointmentDetailResponseSchema

export const appointmentSheetSyncResponseSchema = z.object({
  imported: z.number(),
  updated: z.number(),
  appended: z.number(),
  failed: z.array(z.string()),
})

/** Nested API contract for this module (query / request / response). */
export const appointmentApiContract = {
  query: {
    list: appointmentListQuerySchema,
  },
  request: {
    create: createAppointmentRequestSchema,
    update: updateAppointmentRequestSchema,
  },
  response: {
    list: appointmentListResponseSchema,
    detail: appointmentDetailResponseSchema,
    create: appointmentCreateResponseSchema,
    update: appointmentUpdateResponseSchema,
  },
} satisfies ModuleApiContract
