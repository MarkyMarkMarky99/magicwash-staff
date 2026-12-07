import { jobTicketDepartmentSchema } from '../../../contracts/job-tickets/job-ticket-api.schema.js'
import type { SheetsApiValue } from '../repositories/sheets-api.client.js'

export function parseStaffDepartments(cell: SheetsApiValue | undefined) {
  const departments = String(cell ?? '').split(',').map((value) => value.trim())
  return jobTicketDepartmentSchema.options.filter((department) => departments.includes(department))
}
