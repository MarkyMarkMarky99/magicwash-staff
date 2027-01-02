import type { sheetSyncResponseSchema } from '../../../contracts/shared/sheet-sync.schema.js'
import type { z } from 'zod'
import { ApiError } from '../http/api-error.js'
import type { TableRepository } from '../repositories/table-repository.js'
import type { SheetSyncCells, SheetSyncReader } from './sheet-sync-cells.js'

const UPDATE_BATCH = 25

type SyncResult = z.infer<typeof sheetSyncResponseSchema>

export interface SheetSyncPorts<T extends object> {
  store: () => string
  table: () => Pick<TableRepository<T>, 'read' | 'append'>
  sheet: () => SheetSyncReader<T> & Pick<TableRepository<T>, 'append' | 'updateMany'>
}

interface SheetSyncOptions {
  maxImports: number
  storedInSheet: string
  importNoun: string
  onImport?: () => void
}

export class TableSheetSync<T extends object> {
  constructor(
    private readonly ports: SheetSyncPorts<T>,
    private readonly cells: SheetSyncCells<T>,
    private readonly options: SheetSyncOptions,
  ) {}

  async run(): Promise<SyncResult> {
    const { maxImports, importNoun } = this.options
    if (this.ports.store() !== 'supabase') throw ApiError.conflict(this.options.storedInSheet)
    const table = this.ports.table()
    const sheet = this.ports.sheet()
    const failed: string[] = []
    const sheetRows = await this.cells.read(sheet, failed)
    const tableRows = this.cells.index(await table.read())

    const missing = [...sheetRows].filter(([id]) => !tableRows.has(id))
    if (missing.length > maxImports) {
      throw ApiError.conflict(`Refusing to import ${missing.length} ${importNoun} at once`)
    }
    let imported = 0
    for (const [id, row] of missing) {
      try {
        await table.append(this.cells.row(row, id))
        imported++
      } catch (error) {
        failed.push(id)
        console.error(`Failed to import row into ${importNoun}`, { id, error })
      }
    }
    if (imported > 0) this.options.onImport?.()

    const updates = [...tableRows].flatMap(([id, row]) => {
      const copy = sheetRows.get(id)
      if (!copy) return []
      const patch = this.cells.changes(row, copy)
      return patch ? [{ keyValue: id, patch }] : []
    })
    for (let start = 0; start < updates.length; start += UPDATE_BATCH) {
      await sheet.updateMany(updates.slice(start, start + UPDATE_BATCH))
    }

    let appended = 0
    if ([...tableRows.keys()].some((id) => !sheetRows.has(id))) {
      const existing = await this.cells.readKeysForAppend(sheet)
      for (const [id, row] of tableRows) {
        if (existing.has(id)) continue
        await sheet.append(this.cells.row(row))
        appended++
      }
    }
    return { imported, updated: updates.length, appended, failed }
  }
}
