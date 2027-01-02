import { formatBangkokTimestamp } from '../../utils/bangkok-timestamp.js'
import { serializeCellValue } from '../sheet-value-serializer.js'
import type { ColumnType, TableContract } from '../table-repository.js'
import { WriteRejectedError } from '../write-errors.js'

const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/

const SHEETS_UNIX_EPOCH_DAYS = 25_569

type Cell = ReturnType<typeof serializeCellValue>
export type Row = Record<string, Cell>

function withAudit<T extends object>(
  contract: TableContract<T>,
  input: object,
  operation: 'APPEND' | 'UPDATE',
  now: Date,
): Record<string, unknown> {
  const row = { ...input } as Record<string, unknown>
  const audit = operation === 'APPEND' ? contract.audit?.onAppend : contract.audit?.onUpdate
  for (const column of audit ?? []) {
    if (!Object.hasOwn(contract.columns, column)) throw new WriteRejectedError(operation, 'Unknown audit column')
    const value = Object.hasOwn(row, column) ? row[column] : undefined
    if (value === undefined) {
      row[column] = formatBangkokTimestamp(now)
    } else if (typeof value !== 'string' || !TIMESTAMP.test(value)) {
      throw new WriteRejectedError(operation, 'Audit values must use timestamp format yyyy-MM-dd HH:mm:ss')
    }
  }
  return row
}

function serialize(row: Record<string, unknown>, operation: 'APPEND' | 'UPDATE'): Row {
  try {
    return Object.fromEntries(Object.entries(row).map(([field, value]) => [field, serializeCellValue(value)]))
  } catch {
    throw new WriteRejectedError(operation, 'Unsupported cell value')
  }
}

export function prepareAppend<T extends object>(contract: TableContract<T>, input: Partial<T>, now: Date): Row {
  const defaults = Object.fromEntries(Object.keys(contract.columns).map((field) => [field, '']))
  return serialize({ ...defaults, ...withAudit(contract, input, 'APPEND', now) }, 'APPEND')
}

export function preparePatch<T extends object>(contract: TableContract<T>, input: object, now: Date): Row {
  const row = withAudit(contract, input, 'UPDATE', now)
  delete row[contract.primaryKey]
  return storageValues(serialize(row, 'UPDATE'))
}

export function storageValues(row: Row): Row {
  return Object.fromEntries(Object.entries(row).map(([field, value]) => [field, value === '' ? null : value]))
}

function calendarParts(type: ColumnType, value: string): RegExpExecArray | null {
  if (type === 'date') return DATE.exec(value)
  if (type === 'timestamp') return TIMESTAMP.exec(value)
  return null
}

export function readRow<T extends object>(contract: TableContract<T>, row: Row): Partial<T> {
  const columns: Readonly<Record<string, ColumnType>> = contract.columns
  return Object.fromEntries(Object.entries(row).map(([field, value]) => {
    if (typeof value !== 'string') return [field, value]
    const match = calendarParts(columns[field], value)
    if (!match) return [field, value]
    const [, year, month, day, ...time] = match
    return [field, `Date(${[Number(year), Number(month) - 1, Number(day), ...time.map(Number)].join(',')})`]
  })) as Partial<T>
}

export function updatedRow<T extends object>(contract: TableContract<T>, row: Row): T {
  const fields = Object.keys(contract.columns)
  let last = fields.length - 1
  while (last >= 0 && row[fields[last]] === null) last--
  return Object.fromEntries(fields.map((field, index) => [
    field,
    index <= last ? row[field] ?? '' : null,
  ])) as T
}

export function deletedRow<T extends object>(contract: TableContract<T>, row: Row): T {
  const columns: Readonly<Record<string, ColumnType>> = contract.columns
  const serials = Object.fromEntries(Object.entries(row).map(([field, value]) => {
    if (typeof value !== 'string') return [field, value]
    const match = calendarParts(columns[field], value)
    if (!match) return [field, value]
    const milliseconds = Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4] ?? '00'}:${match[5] ?? '00'}:${match[6] ?? '00'}Z`)
    return [field, milliseconds / 86_400_000 + SHEETS_UNIX_EPOCH_DAYS]
  }))
  return updatedRow(contract, serials)
}
