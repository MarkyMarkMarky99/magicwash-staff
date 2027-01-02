import { normalizeSheetDate, normalizeSheetTimestamp } from '../../../shared/utils/bangkok-datetime.js'
import type { ColumnType, Key, Patch, TableContract, TableRepository } from '../repositories/table-repository.js'
import { sheetTimestamp } from '../utils/sheet-timestamp.js'

export interface SheetSyncReader<T extends object> extends Pick<TableRepository<T>, 'read'> {
  readFresh(): Promise<Partial<T>[]>
}

type Rows<T> = Map<string, Partial<T>>

export interface SheetSyncCells<T extends object> {
  read(sheet: SheetSyncReader<T>, failed: string[]): Promise<Rows<T>>
  readKeysForAppend(sheet: SheetSyncReader<T>): Promise<Set<string>>
  index(rows: readonly Partial<T>[]): Rows<T>
  row(row: Partial<T>, id?: string): Partial<T>
  changes(row: Partial<T>, copy: Partial<T>): Patch<T> | undefined
}

type Cell = string | number | boolean | null
type Columns<T extends object> = Pick<TableContract<T>, 'primaryKey' | 'columns'>

function buildCells<T extends object>(contract: Columns<T>, policy: {
  read(sheet: SheetSyncReader<T>): Promise<Partial<T>[]>
  key(value: unknown, failed?: string[]): string | undefined
  value(type: ColumnType, value: unknown): Cell
  same(type: ColumnType, left: unknown, right: unknown): boolean
}): SheetSyncCells<T> {
  const { primaryKey, columns } = contract
  const fields = Object.keys(columns) as Key<T>[]

  function index(rows: readonly Partial<T>[], failed?: string[]): Rows<T> {
    const indexed: Rows<T> = new Map()
    for (const row of rows) {
      const id = policy.key(row[primaryKey], failed)
      if (id !== undefined) indexed.set(id, row)
    }
    return indexed
  }

  return {
    read: async (sheet, failed) => index(await policy.read(sheet), failed),
    readKeysForAppend: async (sheet) => new Set(index(await sheet.readFresh()).keys()),
    index,
    row: (row, id) => {
      const values = Object.fromEntries(fields.flatMap((field) => {
        const value = policy.value(columns[field], row[field])
        return value === null ? [] : [[field, value]]
      })) as Partial<T>
      return id === undefined ? values : { ...values, [primaryKey]: id }
    },
    changes: (row, copy) => {
      const changed = fields.filter((field) =>
        field !== primaryKey && !policy.same(columns[field], row[field], copy[field]))
      if (changed.length === 0) return undefined
      return Object.fromEntries(changed.map((field) => [field, policy.value(columns[field], row[field]) ?? ''])) as Patch<T>
    },
  }
}

function keyText(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const id = String(value)
  return id.trim() ? id : undefined
}

function gvizValue(type: ColumnType, value: unknown): Cell {
  if (value === null || value === undefined || value === '') return null
  if (type === 'date') return normalizeSheetDate(value) ?? String(value)
  if (type === 'timestamp') return normalizeSheetTimestamp(value)
  if (type === 'number') return Number(value)
  if (type === 'boolean' && typeof value === 'boolean') return value
  return String(value)
}

export function gvizSheetSyncCells<T extends object>(contract: Columns<T>): SheetSyncCells<T> {
  return buildCells<T>(contract, {
    read: (sheet) => sheet.read(),
    key: (value) => keyText(value)?.trim(),
    value: gvizValue,
    same: (type, left, right) => {
      if (type === 'timestamp' && left && right) {
        const time = (value: unknown) => Date.parse(`${normalizeSheetTimestamp(value).replace(' ', 'T')}Z`)
        const difference = Math.abs(time(left) - time(right))
        if (!Number.isNaN(difference)) return difference <= 1000
      }
      const comparable = (value: unknown) => String(gvizValue(type, value) ?? '').trim()
      return comparable(left) === comparable(right)
    },
  })
}

const decimal = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 21 })

function authenticatedValue(type: ColumnType, value: unknown): Cell {
  if (typeof value === 'number') {
    if (type === 'date') return sheetTimestamp(Math.floor(value))?.slice(0, 10) ?? null
    if (type === 'timestamp') return sheetTimestamp(value)
    if (type === 'text') return decimal.format(value)
  }
  return gvizValue(type, value)
}

export function authenticatedSheetSyncCells<T extends object>(contract: Columns<T>): SheetSyncCells<T> {
  return buildCells<T>(contract, {
    read: (sheet) => sheet.readFresh(),
    key: (value, failed) => {
      if (typeof value === 'number' && !/^\d{8}$/.test(String(value))) {
        failed?.push(String(value))
        return undefined
      }
      return keyText(value)
    },
    value: authenticatedValue,
    same: (type, left, right) => String(authenticatedValue(type, left) ?? '') === String(authenticatedValue(type, right) ?? ''),
  })
}
