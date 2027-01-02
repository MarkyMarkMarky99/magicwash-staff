import { z } from 'zod'
import { appointmentTimeSlotSchema, appointmentWritableTypeSchema } from '../appointments/appointment-api.schema.js'
import { customerLinkStateSchema } from '../customer-auth/customer-auth-api.schema.js'
import { customerCreateSchema, customerTypeSchema } from '../customers/customer-api.schema.js'
import type { ModuleApiContract } from '../shared/module-api-contract.js'

export const customerResourceIdSchema = z.string().trim().min(1).max(128).regex(/^[^/,'\s\p{Cc}]+$/u)

export const customerProfileSchema = z.object({
  customerId: z.string(), customerIndex: z.string(), customerName: z.string(),
  phone: z.string().nullable(), address: z.string().nullable(), location: z.string().nullable(),
  registeredDate: z.string().nullable(), email: z.string().nullable(),
  customerType: customerTypeSchema.nullable(),
})

export const customerMeSchema = z.object({
  linkState: customerLinkStateSchema,
  canRegister: z.boolean(),
  profile: customerProfileSchema.nullable(),
})

export const customerRegistrationApi = {
  query: { list: z.never() },
  request: {
    create: customerCreateSchema.pick({ phone: true }).extend({
      phone: z.string().regex(/^0[0-9]{9}$/),
      customerName: z.string().trim().min(1).max(120),
      address: z.string().trim().min(1).max(500),
      email: z.string().trim().email().max(254),
      location: z.string().trim().max(500).nullish(),
    }).strict(),
    update: z.never(),
  },
  response: { list: z.object({}).strict(), create: customerProfileSchema },
} satisfies ModuleApiContract

const customerAppointmentSchema = z.object({
  appointmentId: z.string(), customerId: z.string(), appointmentType: z.string(),
  appointmentDate: z.string(), timeSlot: z.string(), status: z.string(), notes: z.string().nullable(),
  pickupOrderId: z.string().nullable(), deliveryOrderId: z.string().nullable(), deliveryOrderIds: z.array(z.string()),
  deletedAt: z.null(), createdAt: z.string().nullable(),
})

export const customerAppointmentSlotSchema = z.object({
  appointmentDate: z.string().date(),
  timeSlot: appointmentTimeSlotSchema,
}).strict()

export const customerPickupRequestSchema = customerAppointmentSlotSchema.extend({
  notes: z.string().trim().max(500).nullish(),
})

export const customerEditableStatusSchema = z.enum(['PENDING', 'CONFIRMED'])
export const customerAppointmentEditSchema = z.object({
  appointmentId: customerResourceIdSchema,
  expected: z.object({
    appointmentDate: z.string().date(),
    timeSlot: z.string().max(128),
    status: customerEditableStatusSchema,
  }).strict(),
}).strict()

export const customerAppointmentMoveSchema = customerAppointmentEditSchema.extend({
  destination: customerAppointmentSlotSchema,
})

export const customerAppointmentsApi = {
  query: { list: z.object({}).strict() },
  request: {
    create: z.object({
      appointmentType: appointmentWritableTypeSchema,
      ...customerPickupRequestSchema.shape,
      orderId: customerResourceIdSchema.nullish(),
    }).strict().refine(({ appointmentType, orderId }) => (appointmentType === 'DELIVERY') === Boolean(orderId), {
      path: ['orderId'], message: 'Delivery requires exactly one order',
    }),
    update: customerAppointmentMoveSchema,
  },
  response: { list: customerAppointmentSchema, create: customerAppointmentSchema, update: customerAppointmentSchema },
} satisfies ModuleApiContract
