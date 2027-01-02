import type { ReadQueryDTO } from '../dtos/read-query.dto.js'

export type Key<T> = Extract<keyof T, string>
export type Patch<T> = { [K in keyof T]?: T[K] | '' | null }

export interface RowUpdate<T> {
  keyValue: string
  patch: Patch<T>
}

export interface TableRepository<T extends object> {
  read(query?: ReadQueryDTO<Partial<T>>): Promise<Partial<T>[]>
  readByKeys(keys: readonly string[], select?: readonly Key<T>[]): Promise<Partial<T>[]>
  append(row: Partial<T>): Promise<T>
  batchAppend(rows: readonly Partial<T>[]): Promise<T[]>
  update(keyValue: string, patch: Patch<T>): Promise<T>
  updateMany(updates: readonly RowUpdate<T>[]): Promise<T[]>
  delete(keyValue: string, deletedBy: string): Promise<T>
}

export type ColumnType = 'text' | 'number' | 'boolean' | 'date' | 'timestamp'

export interface TableContract<T extends object> {
  schema: string
  table: string
  primaryKey: Key<T>
  columns: Record<Key<T>, ColumnType>
  audit?: { onAppend?: readonly Key<T>[]; onUpdate?: readonly Key<T>[] }
  writes: { append: boolean; update: boolean; delete: boolean }
}
