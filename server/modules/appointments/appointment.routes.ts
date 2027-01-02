import { appointmentApiContract } from '../../../contracts/appointments/appointment-api.schema.js'
import { createCrudRoutes } from '../../shared/http/crud-routes.js'
import { ApiHandler } from '../../shared/http/api-handler.js'
import { ok } from '../../shared/http/response.js'
import { bodyWithSessionActor } from '../../shared/http/session-actor.js'
import type { AppointmentSheetSync } from './appointment-sheet-sync.js'
import type { AppointmentService } from './appointment.service.js'

export function createAppointmentRoutes(service: AppointmentService, sheetSync?: Pick<AppointmentSheetSync, 'run'>) {
  return {
    ...createCrudRoutes(service, appointmentApiContract, { create: ['createdBy'], update: ['updatedBy'] }),
    namedItems: {
      ...(sheetSync ? { 'sheet-sync': new ApiHandler({ POST: async () => ok(await sheetSync.run()) }) } : {}),
      'route-order': new ApiHandler({
        PATCH: async (req) => ok(await service.reorder(bodyWithSessionActor(req, 'updatedBy'))),
      }),
    },
  }
}
