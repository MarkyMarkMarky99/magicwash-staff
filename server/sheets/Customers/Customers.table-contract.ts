import type { z } from 'zod'
import type { TableContract } from '../../shared/repositories/table-repository.js'
import { customersDbContract, type customersRowSchema } from './Customers.db-contract.js'

export const customersTableContract = {
  schema: 'app_data',
  table: 'Customers',
  primaryKey: 'CustomerID',
  columns: {
    Timestamp: 'timestamp',
    CustomerID: 'text',
    CustomerIndex: 'text',
    CustomerName: 'text',
    Phone: 'text',
    Address: 'text',
    Location: 'text',
    RegisteredDate: 'date',
    Facebook: 'text',
    Line: 'text',
    Whatsapp: 'text',
    Email: 'text',
    CustomerType: 'text',
    Source: 'text',
    ScheduledDays: 'text',
    LastVisitDate: 'date',
    PreferredContactMethod: 'text',
    UpdatedAt: 'timestamp',
    UpdatedBy: 'text',
    DeletedAt: 'timestamp',
    PriceGroup: 'text',
  },
  audit: customersDbContract.audit,
  writes: customersDbContract.writes,
} satisfies TableContract<z.infer<typeof customersRowSchema>>
