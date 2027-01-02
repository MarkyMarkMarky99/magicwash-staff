import type { z } from 'zod'
import { invalidateCustomerLabelCache } from '../../shared/customers/customer-label-lookup.js'
import { authenticatedSheetSyncCells } from '../../shared/services/sheet-sync-cells.js'
import { TableSheetSync, type SheetSyncPorts } from '../../shared/services/table-sheet-sync.js'
import type { customersRowSchema } from '../../sheets/Customers/Customers.db-contract.js'
import { customersTableContract } from '../../sheets/Customers/Customers.table-contract.js'

type CustomerRow = z.infer<typeof customersRowSchema>

export class CustomerSheetSync extends TableSheetSync<CustomerRow> {
  constructor(ports: SheetSyncPorts<CustomerRow>) {
    super(ports, authenticatedSheetSyncCells<CustomerRow>(customersTableContract), {
      maxImports: 50,
      storedInSheet: 'Customers are still stored in the sheet',
      importNoun: 'customers',
      onImport: invalidateCustomerLabelCache,
    })
  }
}
