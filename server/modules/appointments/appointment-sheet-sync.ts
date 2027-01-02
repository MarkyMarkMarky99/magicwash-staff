import { gvizSheetSyncCells } from '../../shared/services/sheet-sync-cells.js'
import { TableSheetSync, type SheetSyncPorts } from '../../shared/services/table-sheet-sync.js'
import { appointmentsTableContract } from '../../sheets/Appointments/Appointments.table-contract.js'
import type { AppointmentSheetDbRow } from './appointment.service.js'

export class AppointmentSheetSync extends TableSheetSync<AppointmentSheetDbRow> {
  constructor(ports: SheetSyncPorts<AppointmentSheetDbRow>) {
    super(ports, gvizSheetSyncCells<AppointmentSheetDbRow>(appointmentsTableContract), {
      maxImports: 50,
      storedInSheet: 'Appointments are still stored in the sheet',
      importNoun: 'appointments',
    })
  }
}
