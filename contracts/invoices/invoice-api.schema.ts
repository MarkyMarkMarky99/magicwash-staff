import { z } from 'zod'
import { API_PAGINATION_DEFAULTS } from '../shared/api.schema.js'
import type { ModuleApiContract } from '../shared/module-api-contract.js'
import { isValidItemQuantity } from '../../shared/utils/item-quantity.js'

/** Invoices API contract for invoice reads, creation, and status-only updates. */

export const invoiceStatusSchema = z.enum([
  'DRAFT',
  'UNPAID',
  'OVERDUE',
  'PARTIALLY_PAID',
  'PAID',
  'CANCELLED',
  'VOID',
])

export const invoiceBillingTypeSchema = z.enum(['ORDER', 'CYCLE'])

/** ISO 8601 calendar date (YYYY-MM-DD), no time component. */
const invoiceReadIsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a YYYY-MM-DD date')

// GViz cannot sort `customerName` inside the serialized `customer` cell.
export const invoiceSortFieldSchema = z.enum(['issuedDate', 'dueDate', 'status', 'grandTotal'])

export const MAX_INVOICES_PER_PAGE = 100

export const invoiceListQuerySchema = z.object({
  keyword: z.string().default(''),
  customerId: z.string().trim().min(1).nullable().optional().default(null),
  orderId: z.string().trim().min(1).optional(),
  status: invoiceStatusSchema.nullable().optional().default(null),
  dateFrom: invoiceReadIsoDateSchema.nullable().optional().default(null),
  dateTo: invoiceReadIsoDateSchema.nullable().optional().default(null),
  page: z.coerce.number().int().positive().default(API_PAGINATION_DEFAULTS.page),
  perPage: z.coerce
    .number()
    .int()
    .positive()
    .max(MAX_INVOICES_PER_PAGE)
    .default(API_PAGINATION_DEFAULTS.perPage),
  sortBy: invoiceSortFieldSchema.default('issuedDate'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
})

export const invoiceItemListQuerySchema = z.object({
  customerId: z.string().min(1).optional(),
  orderId: z.string().min(1).optional(),
  sku: z.string().min(1).optional(),
  keyword: z.string().optional(),
  invoiceItemIds: z.string()
    .regex(/^[^,]+(?:,[^,]+){0,199}$/, 'must contain 1 to 200 comma-separated invoice item IDs')
    .describe('Comma-separated exact invoice item IDs, up to 200.')
    .optional(),
  page: z.coerce.number().int().positive().default(API_PAGINATION_DEFAULTS.page),
  perPage: z.coerce.number().int().positive().max(500).default(50),
})

// Adjustment order is significant; preserve it unchanged.

export const invoiceAdjustmentCalculationSchema = z.enum(['FIXED', 'PERCENT'])

export const invoiceAdjustmentInputSchema = z
  .object({
    label: z.string().trim().min(1),
    calculation: invoiceAdjustmentCalculationSchema,
    value: z.number().refine((value) => value !== 0, 'value must not be 0'),
    refSource: z.string().trim().min(1).optional(),
    refCode: z.string().trim().min(1).optional(),
  })
  .strict()
  .refine(
    (adjustment) => (adjustment.refSource === undefined) === (adjustment.refCode === undefined),
    { message: 'refSource and refCode must both be present or both be omitted' },
  )

export type InvoiceAdjustmentInput = z.infer<typeof invoiceAdjustmentInputSchema>

export const invoiceCustomerSnapshotInputSchema = z
  .object({
    customerCode: z.string().trim().min(1),
    customerName: z.string().trim().min(1),
    phone: z.string().trim().min(1).optional(),
    address: z.string().trim().min(1).optional(),
  })
  .strict()

export type InvoiceCustomerSnapshotInput = z.infer<typeof invoiceCustomerSnapshotInputSchema>

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a YYYY-MM-DD date')

// Canonical issued-number format: INV + 2-digit year + 2-digit month + 8 digits.
// Applied to creation input only. Read and update responses stay unconstrained
// because rows predating this rule carry other shapes.
export const invoiceNumberSchema = z
  .string()
  .trim()
  .regex(/^INV\d{12}$/, 'must be INV followed by 12 digits')

export const invoiceLineInputSchema = z
  .object({
    sourceItemId: z.string().trim().min(1).optional(),
    sku: z.string().trim().min(1).optional(),
    description: z.string().trim().min(1),
    unit: z.string().trim().min(1).optional(),
    quantity: z.number().positive(),
    unitPrice: z.number(),
    adjustments: z.array(invoiceAdjustmentInputSchema).default([]),
  })
  .strict()
  .refine((line) => isValidItemQuantity(line.quantity, line.unit), {
    message: 'kg quantity must use at most one decimal place; other units require a whole number',
    path: ['quantity'],
  })

export type InvoiceLineInput = z.infer<typeof invoiceLineInputSchema>

const invoiceCreateFieldsSchema = z
  .object({
    issuedDate: isoDateSchema,
    dueDate: isoDateSchema,
    customer: invoiceCustomerSnapshotInputSchema,
    adjustments: z.array(invoiceAdjustmentInputSchema).default([]),
    items: z.array(invoiceLineInputSchema).min(1),
  })
  .strict()

// billingType describes how many orders an invoice covers, and nothing else:
// ORDER is one invoice for one order, CYCLE is one invoice for a billing
// period. A package purchase is a CYCLE invoice whose period is the package's
// own start and expiry dates — it has no source order, which is exactly what
// keeps it out of the OrderForm linkage stage. Existing order callers stay
// valid without passing a billingType.
const orderInvoiceFieldsSchema = invoiceCreateFieldsSchema.extend({
  billingType: z.literal('ORDER').optional(),
  sourceOrderId: z.string().trim().min(1),
})
const cycleInvoiceFieldsSchema = invoiceCreateFieldsSchema.extend({
  billingType: z.literal('CYCLE'),
  sourceOrderId: z.null().optional(),
  // Required by the schema registry: a CYCLE row must carry its period.
  billingPeriodStart: isoDateSchema,
  billingPeriodEnd: isoDateSchema,
})

export const invoiceDraftWriteSchema = z.union([orderInvoiceFieldsSchema, cycleInvoiceFieldsSchema])
export type InvoiceDraftWriteRequest = z.infer<typeof invoiceDraftWriteSchema>

export const invoiceCreateSchema = z.union([
  orderInvoiceFieldsSchema.extend({ invoiceNumber: invoiceNumberSchema }),
  cycleInvoiceFieldsSchema.extend({ invoiceNumber: invoiceNumberSchema }),
])

export type CreateInvoiceRequest = z.infer<typeof invoiceCreateSchema>

export const invoiceUpdatableStatusSchema = z.enum(['CANCELLED', 'VOID'])

export const invoiceStatusUpdateSchema = z
  .object({ status: invoiceUpdatableStatusSchema })
  .strict()

export type UpdateInvoiceRequest = z.infer<typeof invoiceStatusUpdateSchema>

export const invoiceCustomerSchema = z.object({
  customerCode: z.string().nullable(),
  customerName: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
})

export const invoiceAdjustmentSchema = z.object({
  label: z.string().nullable(),
  calculation: z.string().nullable(),
  value: z.number().nullable(),
  refSource: z.string().nullable(),
  refCode: z.string().nullable(),
})

export const invoiceItemSchema = z.object({
  sourceItemId: z.string().nullable(),
  sku: z.string().nullable(),
  description: z.string().nullable(),
  unit: z.string().nullable(),
  quantity: z.number().nullable(),
  unitPrice: z.number().nullable(),
  subtotal: z.number().nullable(),
  adjustments: z.array(invoiceAdjustmentSchema),
  netTotal: z.number().nullable(),
})

export const invoicePaymentSchema = z.object({
  paymentId: z.string().nullable(),
  amount: z.number().nullable(),
  method: z.enum(['CASH', 'BANK_TRANSFER', 'CREDIT_CARD', 'QR_PROMPTPAY', 'GIFT_VOUCHER', 'OTHER']).nullable(),
  status: z.enum(['PENDING', 'VERIFIED', 'FAILED', 'CANCELLED']),
  paidAt: z.string().nullable(),
  reference: z.string().nullable(),
  proofUrl: z.string().nullable(),
  notes: z.string().nullable(),
})

// Nested portal-sheet values are decoded by the shared GViz transport.
export const invoiceDetailResponseSchema = z.object({
  invoiceNumber: z.string(),
  status: invoiceStatusSchema,
  billingType: invoiceBillingTypeSchema,
  billingPeriodStart: z.string().nullable(),
  billingPeriodEnd: z.string().nullable(),
  issuedDate: z.string(),
  dueDate: z.string(),
  customerId: z.string(),
  customer: invoiceCustomerSchema,
  items: z.array(invoiceItemSchema),
  adjustments: z.array(invoiceAdjustmentSchema),
  payments: z.array(invoicePaymentSchema),
  subtotal: z.number(),
  adjustmentTotal: z.number(),
  grandTotal: z.number(),
  paidAmount: z.number(),
  balanceDue: z.number(),
})

export const invoiceListResponseSchema = invoiceDetailResponseSchema.pick({
  invoiceNumber: true,
  status: true,
  billingType: true,
  billingPeriodStart: true,
  billingPeriodEnd: true,
  issuedDate: true,
  dueDate: true,
  customerId: true,
  customer: true,
  adjustments: true,
  subtotal: true,
  adjustmentTotal: true,
  grandTotal: true,
  paidAmount: true,
  balanceDue: true,
})

export const invoiceItemListResponseSchema = invoiceItemSchema.omit({ adjustments: true }).extend({
  invoiceItemId: z.string(),
  invoiceNumber: z.string(),
  issuedDate: z.string(),
  customerId: z.string(),
  sourceOrderId: z.string().nullable(),
  serviceType: z.string().nullable(),
})

// Keep write-stage outcomes distinct: retry safety depends on what may have persisted.

export const createInvoiceSuccessSchema = z.object({
  kind: z.literal('created'),
  invoiceNumber: z.string(),
  itemCount: z.number(),
  itemsTotal: z.number(),
  invoiceTotal: z.number(),
})

export const invoiceDraftWriteResponseSchema = createInvoiceSuccessSchema.omit({ kind: true }).extend({
  status: z.literal('DRAFT'),
})

export const invoiceDraftDeleteResponseSchema = z.object({
  invoiceNumber: z.string(),
  deleted: z.literal(true),
})

export const invoiceDraftApproveResponseSchema = z.object({
  invoiceNumber: z.string(),
  status: z.literal('ISSUED'),
  viewSynced: z.boolean(),
  orderLinked: z.boolean(),
})

export type InvoiceDraftWriteResponse = z.infer<typeof invoiceDraftWriteResponseSchema>
export type InvoiceDraftDeleteResponse = z.infer<typeof invoiceDraftDeleteResponseSchema>
export type InvoiceDraftApproveResponse = z.infer<typeof invoiceDraftApproveResponseSchema>

export const createInvoiceValidationErrorSchema = z.object({
  kind: z.literal('validation_error'),
  issues: z.array(z.object({ path: z.string(), message: z.string() })),
})

/** `rejected` means the stage definitively did not write; `unknown` may have written. */
export const invoiceWriteFailureCertaintySchema = z.enum(['rejected', 'unknown'])

export const createInvoiceItemsFailedSchema = z.object({
  kind: z.literal('items_write_failed'),
  message: z.string(),
  certainty: invoiceWriteFailureCertaintySchema,
})

export const createInvoiceHeaderFailedSchema = z.object({
  kind: z.literal('invoice_write_failed'),
  invoiceNumber: z.string(),
  itemCount: z.number(),
  certainty: invoiceWriteFailureCertaintySchema,
  // Items may already exist; never offer a plain retry.
})

export const createInvoiceOrderLinkFailedSchema = z.object({
  kind: z.literal('order_link_failed'),
  invoiceNumber: z.string(),
  sourceOrderId: z.string(),
  certainty: invoiceWriteFailureCertaintySchema,
  // The invoice already exists; never retry creation.
})

export const createInvoiceViewSyncFailedSchema = z.object({
  kind: z.literal('invoice_view_sync_failed'),
  invoiceNumber: z.string(),
  message: z.string(),
  certainty: invoiceWriteFailureCertaintySchema,
  // The invoice already exists; never retry creation.
})

export const createInvoiceResponseSchema = z.discriminatedUnion('kind', [
  createInvoiceSuccessSchema,
  createInvoiceValidationErrorSchema,
  createInvoiceItemsFailedSchema,
  createInvoiceHeaderFailedSchema,
  createInvoiceOrderLinkFailedSchema,
  createInvoiceViewSyncFailedSchema,
])

export type CreateInvoiceSuccess = z.infer<typeof createInvoiceSuccessSchema>
export type CreateInvoiceValidationError = z.infer<typeof createInvoiceValidationErrorSchema>
export type CreateInvoiceItemsFailed = z.infer<typeof createInvoiceItemsFailedSchema>
export type CreateInvoiceHeaderFailed = z.infer<typeof createInvoiceHeaderFailedSchema>
export type CreateInvoiceOrderLinkFailed = z.infer<typeof createInvoiceOrderLinkFailedSchema>
export type CreateInvoiceViewSyncFailed = z.infer<typeof createInvoiceViewSyncFailedSchema>
export type CreateInvoiceResponse = z.infer<typeof createInvoiceResponseSchema>

export const invoiceUpdateResponseSchema = z.object({
  invoiceNumber: z.string(),
  status: invoiceUpdatableStatusSchema,
  viewSynced: z.boolean(),
})

export type UpdateInvoiceResponse = z.infer<typeof invoiceUpdateResponseSchema>

// Duplicate-number checks are advisory; lookup failure must not block issuance.

export const invoiceNumberCheckResultSchema = z.object({
  invoiceNumber: z.string(),
  exists: z.boolean(),
})

export type InvoiceNumberCheckResult = z.infer<typeof invoiceNumberCheckResultSchema>

// Request and response for the separate POST /api/invoice-prints operation.
export const invoicePrintRequestSchema = z
  .object({
    invoiceNumber: z.string().trim().min(1),
  })
  .strict()

export const invoicePrintResponseSchema = z
  .object({
    success: z.literal(true),
    accepted: z.literal(true),
    printerName: z.string().min(1),
    invoiceNumber: z.string().min(1),
  })
  .strict()

export type InvoicePrintRequest = z.infer<typeof invoicePrintRequestSchema>
export type InvoicePrintResponse = z.infer<typeof invoicePrintResponseSchema>

export const invoiceApiContract = {
  query: { list: invoiceListQuerySchema },
  request: {
    create: invoiceCreateSchema,
    update: invoiceStatusUpdateSchema,
  },
  response: {
    list: invoiceListResponseSchema,
    detail: invoiceDetailResponseSchema,
    create: createInvoiceSuccessSchema,
    update: invoiceUpdateResponseSchema,
  },
} satisfies ModuleApiContract
