import type { z } from 'zod'
import type { TableContract } from '../../shared/repositories/table-repository.js'
import type { appointmentsRowSchema } from './Appointments.db-contract.js'

export const appointmentsTableContract = {
  schema: 'app_data',
  table: 'Appointments',
  primaryKey: 'AppointmentID',
  columns: {
    AppointmentID: 'text',
    CustomerID: 'text',
    AppointmentType: 'text',
    AppointmentDate: 'date',
    TimeSlot: 'text',
    Status: 'text',
    Address: 'text',
    PickupOrderID: 'text',
    DeliveryOrderID: 'text',
    Notes: 'text',
    CreatedAt: 'timestamp',
    UpdatedAt: 'timestamp',
    CreatedBy: 'text',
    UpdatedBy: 'text',
    ServiceTier: 'text',
    DeletedAt: 'timestamp',
    DeletedBy: 'text',
    Vehicle: 'text',
    RouteOrder: 'number',
  },
  audit: { onAppend: ['CreatedAt', 'UpdatedAt'], onUpdate: ['UpdatedAt'] },
  writes: { append: true, update: true, delete: false },
} satisfies TableContract<z.infer<typeof appointmentsRowSchema>>
