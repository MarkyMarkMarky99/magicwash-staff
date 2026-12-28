import { z } from 'zod'
import { API_PAGINATION_DEFAULTS } from '../shared/api.schema.js'
import type { ModuleApiContract } from '../shared/module-api-contract.js'

export const jobTicketScopeSchema = z.enum(['ITEM', 'ORDER'])
export const jobTicketDepartmentSchema = z.enum([
  'Tagging',
  'Washing',
  'DryCleaning',
  'Ironing',
  'Folding',
  'Packaging',
  'Logistics',
])
export const jobTicketStatusSchema = z.enum(['Pending', 'In Progress', 'Completed', 'Cancelled'])

export const jobTicketDepartmentWorkQuerySchema = z.object({
  department: jobTicketDepartmentSchema,
  date: z.string().date().optional(),
})

export const jobTicketListQuerySchema = z.object({
  keyword: z.string().default(''),
  page: z.coerce.number().int().positive().default(API_PAGINATION_DEFAULTS.page),
  perPage: z.coerce.number().int().positive().max(10_000).default(500),
  sortBy: z.enum(['createdAt', 'stepNo', 'dueDate', 'completedAt']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  orderId: z.string().trim().min(1).optional(),
  laundryItemId: z.string().trim().min(1).optional(),
  department: jobTicketDepartmentSchema.optional(),
  status: jobTicketStatusSchema.optional(),
})

export const jobTicketUpdateSchema = z.object({
  status: jobTicketStatusSchema,
  updatedBy: z.string().trim().min(1),
})

export const jobTicketResponseSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  laundryItemId: z.string().nullable(),
  scope: jobTicketScopeSchema,
  taskCode: z.string().nullable(),
  department: jobTicketDepartmentSchema,
  stepNo: z.number().int().min(0),
  customerId: z.string().nullable(),
  orderName: z.string().nullable(),
  dueDate: z.string().nullable(),
  specialInstructions: z.string().nullable(),
  notes: z.string().nullable(),
  status: jobTicketStatusSchema,
  startedAt: z.string().nullable(),
  startedBy: z.string().nullable(),
  completedAt: z.string().nullable(),
  scannedBy: z.string().nullable(),
  photoEvidenceUrl: z.string().nullable(),
  createdAt: z.string().nullable(),
  createdBy: z.string().nullable(),
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
  deletedAt: z.string().nullable(),
  deletedBy: z.string().nullable(),
  workMinutes: z.number().nullable(),
  itemId: z.string().nullable(),
})

export const jobTicketStartOrderRequestSchema = z.object({
  orderId: z.string().trim().min(1),
  department: jobTicketDepartmentSchema,
  scannedBy: z.string().trim().min(1),
})

const jobTicketCloseDepartmentSchema = z.enum(['Washing', 'DryCleaning', 'Ironing', 'Folding', 'Packaging', 'Logistics'])

export const jobTicketCompleteOrderRequestSchema = z.object({
  orderId: z.string().trim().min(1),
  department: jobTicketCloseDepartmentSchema,
})

export const jobTicketCompleteOrdersRequestSchema = z.object({
  department: jobTicketCloseDepartmentSchema,
  orderIds: z.array(z.string().trim().min(1)).min(1).max(200)
    .refine(orderIds => new Set(orderIds).size === orderIds.length, 'Order IDs must be unique'),
}).strict()

const jobTicketCompletedSchema = z.object({
  ticketId: z.string(),
  status: z.literal('Completed'),
  startedAt: z.string(),
  startedBy: z.string().nullable(),
  completedAt: z.string(),
})

const jobTicketCloseWriteFailedSchema = z.object({
  kind: z.literal('write_failed'),
  certainty: z.enum(['rejected', 'unknown']),
})

export const jobTicketCompleteOrderResponseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('completed'),
    completed: z.array(jobTicketCompletedSchema),
    scannedBy: z.string(),
  }),
  jobTicketCloseWriteFailedSchema,
])

export const jobTicketCompleteOrdersResponseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('completed'),
    scannedBy: z.string(),
    results: z.array(z.object({ orderId: z.string(), completed: z.array(jobTicketCompletedSchema) })),
  }),
  jobTicketCloseWriteFailedSchema,
])

export const jobTicketReopenRequestSchema = z.object({
  orderId: z.string().trim().min(1),
  department: jobTicketDepartmentSchema,
  ticketIds: z.array(z.string().trim().min(1)).min(1),
  reason: z.string().trim().min(1).regex(/^[^\r\n]+$/, 'Reason must be one line'),
}).strict()

const jobTicketReopenResultsSchema = z.object({
  results: z.array(z.discriminatedUnion('outcome', [
    z.object({ ticketId: z.string(), outcome: z.literal('reopened') }),
    z.object({ ticketId: z.string(), outcome: z.literal('already_reopened') }),
    z.object({ ticketId: z.string(), outcome: z.literal('blocked'),
      reason: z.enum(['later_step', 'legacy_void']), blockedByDepartment: jobTicketDepartmentSchema.optional() }),
    z.object({ ticketId: z.string(), outcome: z.literal('skipped'), reason: z.enum(['not_found', 'status_changed']) }),
  ])),
  voidsWritten: z.array(z.object({ id: z.string(), ticketId: z.string(), earnId: z.string() })),
})

export const jobTicketReopenResponseSchema = z.discriminatedUnion('kind', [
  jobTicketReopenResultsSchema.extend({ kind: z.literal('completed') }),
  jobTicketReopenResultsSchema.extend({ kind: z.literal('write_failed'), certainty: z.enum(['rejected', 'unknown']) }),
])

export const jobTicketAdvanceRequestSchema = z.object({
  department: jobTicketDepartmentSchema,
  fromStatus: z.enum(['Pending', 'In Progress']),
  tickets: z.array(z.object({
    ticketId: z.string().trim().min(1),
    orderId: z.string().trim().min(1),
    observedStatus: z.enum(['Pending', 'In Progress']).optional(),
  })).min(1).max(200),
  scannedBy: z.string().trim().min(1),
})

const routeBlockReasonSchema = z.enum(['earlier_unfinished', 'earlier_cancelled', 'later_completed', 'bagged'])
const routeChangeSchema = z.object({
  ticketId: z.string(),
  department: jobTicketDepartmentSchema,
  laundryItemId: z.string(),
})
const routeChanges = { autoCompleted: z.array(routeChangeSchema), reset: z.array(routeChangeSchema) }

const jobTicketAdvanceBlockedSchema = z.object({
  ticketId: z.string(),
  laundryItemId: z.string().nullable(),
  blockedByDepartment: jobTicketDepartmentSchema,
  reason: routeBlockReasonSchema.optional(),
})

const jobTicketAdvanceSkippedSchema = z.object({
  ticketId: z.string(),
  reason: z.enum(['not_found', 'status_changed', 'already_completed', 'same_garment']),
})

export const jobTicketAdvanceResponseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('completed'),
    advanced: z.array(z.object({
      ticketId: z.string(),
      laundryItemId: z.string().nullable(),
      status: z.enum(['In Progress', 'Completed']),
      startedAt: z.string().nullable(),
      startedBy: z.string().nullable(),
      completedAt: z.string().nullable(),
    })),
    blocked: z.array(jobTicketAdvanceBlockedSchema),
    skipped: z.array(jobTicketAdvanceSkippedSchema),
    ...routeChanges,
    scoreFailed: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal('write_failed'),
    certainty: z.enum(['rejected', 'unknown']),
    blocked: z.array(jobTicketAdvanceBlockedSchema),
    skipped: z.array(jobTicketAdvanceSkippedSchema),
  }),
])

const jobTicketStartOrderBlockedSchema = z.object({
  ticketId: z.string(),
  laundryItemId: z.string(),
  blockedByDepartment: jobTicketDepartmentSchema,
  reason: routeBlockReasonSchema.optional(),
})

export const jobTicketStartOrderResponseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('completed'),
    advanced: z.array(z.object({
      ticketId: z.string(),
      laundryItemId: z.string(),
      status: z.literal('In Progress'),
      startedAt: z.string().nullable(),
      startedBy: z.string().nullable(),
    })),
    blocked: z.array(jobTicketStartOrderBlockedSchema),
    skippedWithoutTag: z.number().int().min(0),
    ...routeChanges,
    skippedSameGarment: z.number().int().min(0),
    skippedStatusChanged: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal('write_failed'),
    certainty: z.enum(['rejected', 'unknown']),
    blocked: z.array(jobTicketStartOrderBlockedSchema),
    skippedWithoutTag: z.number().int().min(0),
  }),
])

export const jobTicketListItemResponseSchema = jobTicketResponseSchema.extend({
  customerName: z.string().nullable(),
  customerIndex: z.string().nullable(),
})

export const jobTicketApiContract = {
  query: { list: jobTicketListQuerySchema },
  request: { create: z.never(), update: jobTicketUpdateSchema },
  response: {
    list: jobTicketListItemResponseSchema,
    detail: jobTicketResponseSchema,
    update: jobTicketResponseSchema,
  },
} satisfies ModuleApiContract
