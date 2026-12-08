import { appointmentApiContract } from '../../../contracts/appointments/appointment-api.schema.js'
import { createCrudRoutes } from '../../shared/http/crud-routes.js'
import type { AppointmentService } from './appointment.service.js'

export function createAppointmentRoutes(service: AppointmentService) {
  return createCrudRoutes(service, appointmentApiContract, { create: ['createdBy'], update: ['updatedBy'] })
}
