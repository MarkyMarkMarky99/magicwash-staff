import type { Pool, PoolClient, QueryResult } from 'pg'
import type { ReadQueryDTO } from '../../dtos/read-query.dto.js'
import type { Key, Patch, RowUpdate, TableContract, TableRepository } from '../table-repository.js'
import {
  DuplicatePrimaryKeyError,
  WriteRejectedError,
  WriteTransportError,
} from '../write-errors.js'
import { deletedRow, prepareAppend, preparePatch, readRow, storageValues, updatedRow, type Row } from './sheet-compat.js'
import { isServerRejection, sqlState } from './sql-errors.js'
import { SqlBuilder, transactionQueries, type SqlQuery } from './sql-builder.js'

type Operation = 'APPEND' | 'UPDATE' | 'DELETE'

export class PostgresRepository<T extends object> implements TableRepository<T> {
  private readonly contract: TableContract<T>
  private readonly pool: () => Pool
  private readonly transaction?: Pick<PoolClient, 'query'>
  private readonly now: () => Date
  private readonly sql: SqlBuilder<T>

  constructor(input: { contract: TableContract<T>; pool: () => Pool; transaction?: Pick<PoolClient, 'query'>; now?: () => Date }) {
    this.contract = input.contract
    this.pool = input.pool
    this.transaction = input.transaction
    this.now = input.now ?? (() => new Date())
    this.sql = new SqlBuilder(input.contract)
  }

  async read(query?: ReadQueryDTO<Partial<T>>): Promise<Partial<T>[]> {
    return this.readRows(this.sql.read(query))
  }

  async readByKeys(keys: readonly string[], select?: readonly Key<T>[]): Promise<Partial<T>[]> {
    const query = this.sql.readByKeys(keys, select)
    return keys.length ? this.readRows(query) : []
  }

  private async readRows(query: SqlQuery): Promise<Partial<T>[]> {
    const pool = this.transaction ?? this.pool()
    let result: QueryResult<Row>
    try {
      result = await pool.query<Row>(query)
    } catch (error) {
      throw new Error(`Postgres read failed (${sqlState(error)})`)
    }
    return result.rows.map((row) => readRow(this.contract, row))
  }

  async append(row: Partial<T>): Promise<T> {
    return (await this.batchAppend([row]))[0]
  }

  async batchAppend(rows: readonly Partial<T>[]): Promise<T[]> {
    this.requireWrite('append')
    if (rows.length === 0) throw new WriteRejectedError('APPEND', 'Cannot append an empty set of rows.')

    const timestamp = this.now()
    const prepared = rows.map((row) => prepareAppend(this.contract, row, timestamp))
    const query = this.sql.insert(prepared.map(storageValues))
    const keys = new Set<string>()
    for (const row of prepared) {
      const key = String(row[this.contract.primaryKey] ?? '').trim()
      if (!key) continue
      if (keys.has(key)) throw new DuplicatePrimaryKeyError('APPEND', this.contract.primaryKey)
      keys.add(key)
    }
    await this.runWrite('APPEND', query)
    return prepared as T[]
  }

  async update(keyValue: string, patch: Patch<T>): Promise<T> {
    this.requireWrite('update')
    this.requireKey(keyValue, 'update')
    const prepared = preparePatch(this.contract, patch, this.now())
    if (Object.keys(prepared).length === 0) {
      throw new WriteRejectedError('UPDATE', 'Cannot update an empty set of ranges.')
    }

    const result = await this.runWrite('UPDATE', this.sql.update(keyValue, prepared))
    return updatedRow(this.contract, this.requireRow(result, 'UPDATE'))
  }

  async updateMany(updates: readonly RowUpdate<T>[]): Promise<T[]> {
    this.requireWrite('update')
    if (updates.length === 0) throw new WriteRejectedError('UPDATE', 'Cannot update an empty set of rows.')

    const normalized = new Set<string>()
    for (const { keyValue } of updates) {
      this.requireKey(keyValue, 'update')
      const key = keyValue.trim()
      if (normalized.has(key)) throw new WriteRejectedError('UPDATE', 'Duplicate primary key in update batch.')
      normalized.add(key)
    }

    const timestamp = this.now()
    const prepared = updates.map(({ keyValue, patch }) => ({
      key: keyValue.trim(),
      patch: preparePatch(this.contract, patch, timestamp),
    }))
    if (prepared.every(({ patch }) => Object.keys(patch).length === 0)) {
      throw new WriteRejectedError('UPDATE', 'Cannot update an empty set of ranges.')
    }

    const statements = prepared.map(({ key, patch }, index) => ({ key, index, query: this.sql.update(key, patch) }))
    statements.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    if (this.transaction) {
      const rows: Row[] = []
      for (const { index, query } of statements) {
        rows[index] = this.requireRow(await this.runWrite('UPDATE', query), 'UPDATE')
      }
      return rows.map((row) => updatedRow(this.contract, row))
    }
    const client = await this.connect('UPDATE')
    const rows: Row[] = []
    let phase: 'begin' | 'statements' | 'commit' = 'begin'
    let discard = false

    try {
      await client.query(transactionQueries.begin)
      phase = 'statements'
      for (const { index, query } of statements) {
        rows[index] = this.requireRow(await client.query<Row>(query), 'UPDATE')
      }
      phase = 'commit'
      const result = await client.query(transactionQueries.commit)
      if (result.command === 'ROLLBACK') throw new WriteRejectedError('UPDATE', 'Postgres rolled back the update.')
    } catch (error) {
      let rolledBack = false
      if (phase !== 'begin') {
        try {
          rolledBack = (await client.query(transactionQueries.rollback)).command === 'ROLLBACK'
        } catch {
          discard = true
        }
      }
      const mapped = this.mapWriteError('UPDATE', error, phase === 'begin' || (phase === 'statements' && rolledBack))
      discard ||= mapped instanceof WriteTransportError || phase === 'begin' || (phase === 'commit' && !rolledBack)
      throw mapped
    } finally {
      client.release(discard)
    }

    return rows.map((row) => updatedRow(this.contract, row))
  }

  async delete(keyValue: string, _deletedBy: string): Promise<T> {
    this.requireWrite('delete')
    this.requireKey(keyValue, 'delete')
    const result = await this.runWrite('DELETE', this.sql.delete(keyValue))
    return deletedRow(this.contract, this.requireRow(result, 'DELETE'))
  }

  private requireWrite(operation: 'append' | 'update' | 'delete'): void {
    if (!this.contract.writes[operation]) throw new Error(`${operation} is not supported by this table`)
  }

  private requireKey(key: string, operation: 'update' | 'delete'): void {
    if (typeof key !== 'string' || key.trim() === '') throw new Error(`Repository ${operation} requires a non-empty id`)
  }

  private requireRow(result: QueryResult<Row>, operation: Operation): Row {
    const row = result.rows[0]
    if (!row) throw new WriteRejectedError(operation, 'No row found for primary key.')
    return row
  }

  private async connect(operation: Operation): Promise<PoolClient> {
    const pool = this.pool()
    try {
      return await pool.connect()
    } catch (error) {
      throw new WriteRejectedError(operation, `Could not connect to Postgres before sending the write (${sqlState(error)}).`)
    }
  }

  private async runWrite(operation: Operation, query: SqlQuery): Promise<QueryResult<Row>> {
    if (this.transaction) {
      try {
        return await this.transaction.query<Row>(query)
      } catch (error) {
        throw this.mapWriteError(operation, error, false)
      }
    }
    const client = await this.connect(operation)
    let discard = false
    try {
      return await client.query<Row>(query)
    } catch (error) {
      const mapped = this.mapWriteError(operation, error, false)
      discard = mapped instanceof WriteTransportError
      throw mapped
    } finally {
      client.release(discard)
    }
  }

  private mapWriteError(operation: Operation, error: unknown, confirmedRejected: boolean): WriteRejectedError | WriteTransportError {
    if (error instanceof WriteRejectedError) return error
    if (operation === 'APPEND' && sqlState(error) === '23505') return new DuplicatePrimaryKeyError(operation, this.contract.primaryKey)
    if (isServerRejection(error)) return new WriteRejectedError(operation, `Postgres rejected the write (${sqlState(error)}).`)
    if (confirmedRejected) return new WriteRejectedError(operation, 'Postgres did not commit the write.')
    return new WriteTransportError(operation, `Postgres write outcome is unknown (${sqlState(error)}).`)
  }
}
