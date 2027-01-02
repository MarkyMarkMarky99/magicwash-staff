import { z } from 'zod'
import type { ModuleApiContract } from '../shared/module-api-contract.js'

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()])

export const customerOrdersApi = {
  query: { list: z.object({}).strict() },
  response: {
    list: z.object({
      orderId: cell,
      customerId: cell,
      orderNumber: cell,
      invoiceNumber: cell,
      receivedDate: cell,
      dueDate: cell,
      serviceType: cell,
      status: cell,
      quantity: cell,
      note: cell,
      itemsJson: z.string(),
      syncedAt: z.string(),
      createdAt: cell,
      photos: z.array(z.object({ imageUrl: z.string().url(), label: z.string() })),
    }),
  },
} satisfies ModuleApiContract

export const customerInvoicesApi = {
  query: { list: z.object({}).strict() },
  response: {
    list: z.object({
      invoiceNumber: cell,
      status: cell,
      billingType: cell,
      billingPeriodStart: cell,
      billingPeriodEnd: cell,
      issuedDate: cell,
      dueDate: cell,
      customerId: cell,
      customerJson: z.string(),
      itemsJson: z.string(),
      adjustmentsJson: z.string(),
      paymentsJson: z.string(),
      subtotal: z.number(),
      adjustmentTotal: z.number(),
      grandTotal: z.number(),
      paidAmount: z.number(),
      balanceDue: z.number(),
    }),
  },
} satisfies ModuleApiContract

