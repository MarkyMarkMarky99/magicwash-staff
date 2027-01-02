import { z } from 'zod'
import { appointmentTimeSlotSchema } from '../appointments/appointment-api.schema.js'
import {
  customerAppointmentEditSchema, customerAppointmentMoveSchema, customerAppointmentsApi, customerEditableStatusSchema,
  customerPickupRequestSchema, customerProfileSchema, customerRegistrationApi,
} from '../customer-app/customer-app-api.schema.js'

export const botCardAccountSchema = z.object({ userId: z.string().regex(/^U[0-9a-f]{32}$/) }).strict()

export const botRegistrationSchema = customerRegistrationApi.request.create.extend(botCardAccountSchema.shape)
export const botPickupSchema = customerPickupRequestSchema.extend(botCardAccountSchema.shape)
export const botMoveSchema = customerAppointmentMoveSchema.extend(botCardAccountSchema.shape)
export const botCancelSchema = customerAppointmentEditSchema.extend(botCardAccountSchema.shape)
export const botAppointmentResultSchema = customerAppointmentsApi.response.create.pick({
  appointmentId: true, appointmentType: true, appointmentDate: true, timeSlot: true, status: true, notes: true,
})

const availabilitySchema = z.object({
  appointmentDate: z.string().date(),
  timeSlots: z.array(appointmentTimeSlotSchema),
}).array()

export const botCardContextSchema = z.discriminatedUnion('linkState', [
  z.object({ linkState: z.literal('unlinked') }),
  z.object({ linkState: z.literal('waiting_for_approval') }),
  z.object({
    linkState: z.literal('linked'),
    profile: customerProfileSchema.pick({ customerName: true, address: true }),
    appointments: z.object({
      appointmentId: z.string(), appointmentType: z.string(), appointmentDate: z.string().date(),
      timeSlot: z.string(), status: customerEditableStatusSchema, moveAvailability: availabilitySchema,
    }).array(),
    pickupBlockedByOpenOrder: z.boolean(),
    pickupAvailability: availabilitySchema,
  }),
])
