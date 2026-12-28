import { z } from 'zod'

export const activeOrderStageSchema = z.enum(['BEFORE_APPROVE', 'NO_JOBS', 'WASHING', 'IRONING', 'FOLDING', 'PACKAGING', 'READY'])

export const activeOrderRowSchema = z.object({
  orderId: z.string(),
  orderNumber: z.string().nullable(),
  customerId: z.string(),
  dueDate: z.string().nullable(),
  serviceType: z.string().nullable(),
  quantity: z.number().nullable(),
  stage: activeOrderStageSchema,
  completedJobs: z.number().int().nonnegative(),
  totalJobs: z.number().int().nonnegative(),
  dryCleaning: z.boolean(),
})
