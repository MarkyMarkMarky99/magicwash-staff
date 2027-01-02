import { normalizeSheetDate, normalizeSheetTimestamp } from '../../../shared/utils/bangkok-datetime.js'
import type { appointmentSheetSyncResponseSchema } from '../../../contracts/appointments/appointment-api.schema.js'
import type { z } from 'zod'
import { ApiError } from '../../shared/http/api-error.js'
import type { Patch, TableRepository } from '../../shared/repositories/table-repository.js'
import { appointmentsTableContract } from '../../sheets/Appointments/Appointments.table-contract.js'
import type { AppointmentSheetDbRow } from './appointment.service.js'

const MAX_IMPORTS = 50
const UPDATE_BATCH = 25

type Row = Partial<AppointmentSheetDbRow>
type Column = keyof typeof appointmentsTableContract.columns
type SyncResult = z.infer<typeof appointmentSheetSyncResponseSchema>

interface SheetSyncPorts {
  store: () => string
  table: () => Pick<TableRepository<AppointmentSheetDbRow>, 'read' | 'append'>
  sheet: () => Pick<TableRepository<AppointmentSheetDbRow>, 'read' | 'append' | 'updateMany'> & {
    readFresh(): Promise<Row[]>
  }
}

const columns = Object.keys(appointmentsTableContract.columns) as Column[]

function plainValue(column: Column, value: unknown): string | number | null {
  if (value === null || value === undefined || value === '') return null
  const type = appointmentsTableContract.columns[column]
  if (type === 'date') return normalizeSheetDate(value) ?? String(value)
  if (type === 'timestamp') return normalizeSheetTimestamp(value)
  return type === 'number' ? Number(value) : String(value)
}

function isSame(column: Column, left: unknown, right: unknown): boolean {
  if (appointmentsTableContract.columns[column] === 'timestamp' && left && right) {
    const time = (value: unknown) => Date.parse(`${normalizeSheetTimestamp(value).replace(' ', 'T')}Z`)
    const difference = Math.abs(time(left) - time(right))
    if (!Number.isNaN(difference)) return difference <= 1000
  }
  const comparable = (value: unknown) => String(plainValue(column, value) ?? '').trim()
  return comparable(left) === comparable(right)
}

function plainRow(row: Row): Row {
  return Object.fromEntries(columns.flatMap((column) => {
    const value = plainValue(column, row[column])
    return value === null ? [] : [[column, value]]
  })) as Row
}

function keyed(rows: readonly Row[]): Map<string, Row> {
  return new Map(rows.flatMap((row) => {
    const id = row.AppointmentID?.trim()
    return id ? [[id, row] as const] : []
  }))
}

export class AppointmentSheetSync {
  constructor(private readonly ports: SheetSyncPorts) {}

  async run(): Promise<SyncResult> {
    if (this.ports.store() !== 'supabase') throw ApiError.conflict('Appointments are still stored in the sheet')
    const table = this.ports.table()
    const sheet = this.ports.sheet()
    const sheetRows = keyed(await sheet.read())
    const tableRows = keyed(await table.read())

    const missing = [...sheetRows].filter(([id]) => !tableRows.has(id))
    if (missing.length > MAX_IMPORTS) {
      throw ApiError.conflict(`Refusing to import ${missing.length} appointments at once`)
    }
    const failed: string[] = []
    for (const [id, row] of missing) {
      try {
        await table.append({ ...plainRow(row), AppointmentID: id })
      } catch (error) {
        failed.push(id)
        console.error('Appointment import failed', { id, error })
      }
    }

    const updates = [...tableRows].flatMap(([id, row]) => {
      const copy = sheetRows.get(id)
      if (!copy) return []
      const changed = columns.filter((column) =>
        column !== 'AppointmentID' && !isSame(column, row[column], copy[column]))
      if (changed.length === 0) return []
      const patch = Object.fromEntries(changed.map((column) => [column, plainValue(column, row[column]) ?? '']))
      return [{ keyValue: id, patch: patch as Patch<AppointmentSheetDbRow> }]
    })
    for (let start = 0; start < updates.length; start += UPDATE_BATCH) {
      await sheet.updateMany(updates.slice(start, start + UPDATE_BATCH))
    }

    let appended = 0
    if ([...tableRows.keys()].some((id) => !sheetRows.has(id))) {
      const existing = keyed(await sheet.readFresh())
      for (const [id, row] of tableRows) {
        if (existing.has(id)) continue
        await sheet.append(plainRow(row))
        appended++
      }
    }
    return { imported: missing.length - failed.length, updated: updates.length, appended, failed }
  }
}
