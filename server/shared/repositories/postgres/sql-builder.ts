import type { ReadQueryDTO } from '../../dtos/read-query.dto.js'
import type { ColumnType, Key, TableContract } from '../table-repository.js'

export interface SqlQuery {
  text: string
  values: unknown[]
}

function identifier(name: string): string {
  if (name === '' || name.includes('\0')) throw new Error('Invalid SQL identifier')
  return `"${name.replaceAll('"', '""')}"`
}

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || value === ''
}

function filterValue(value: unknown): string {
  return String(value).replaceAll("'", '')
}

export class SqlBuilder<T extends object> {
  private readonly columns: Readonly<Record<string, ColumnType>>
  private readonly fields: readonly string[]
  private readonly table: string
  private readonly key: string
  private readonly keyField: Key<T>

  constructor(contract: TableContract<T>) {
    this.columns = { ...contract.columns }
    this.fields = Object.keys(this.columns)
    this.table = `${identifier(contract.schema)}.${identifier(contract.table)}`
    this.keyField = contract.primaryKey
    this.key = this.column(this.keyField)
  }

  private column(field: string): string {
    if (!Object.hasOwn(this.columns, field)) throw new Error('Unknown repository column')
    return identifier(field)
  }

  private projection(fields?: readonly string[]): string {
    return (fields?.length ? fields : this.fields).map((field) => {
      const column = this.column(field)
      const type = this.columns[field]
      if (type === 'date' || type === 'timestamp') return `t.${column}::text AS ${column}`
      if (type === 'number') return `t.${column}::double precision AS ${column}`
      return `t.${column}`
    }).join(', ')
  }

  read(query?: ReadQueryDTO<Partial<T>>): SqlQuery {
    const projection = this.projection(query?.select)
    const values: unknown[] = []
    const bind = (value: unknown) => `$${values.push(value)}`
    const where = new Map(Object.entries(query?.where ?? {}))
    if (typeof query?.id === 'string' && query.id.trim() !== '') {
      where.set(this.keyField, query.id)
    }

    const filters: string[] = []
    for (const [field, value] of where) {
      const column = this.column(field)
      if (!isBlank(value)) filters.push(`t.${column} = ${bind(filterValue(value))}`)
    }
    if (query?.search) {
      const fields = query.search.fields.map((field) => `t.${this.column(field)}`)
      if (!isBlank(query.search.keyword) && fields.length > 0) {
        const parameter = bind(filterValue(query.search.keyword))
        filters.push(`(${fields.map((field) => `strpos(${field}::text, ${parameter}) > 0`).join(' OR ')})`)
      }
    }

    let text = `SELECT ${projection} FROM ${this.table} AS t`
    if (filters.length) text += ` WHERE ${filters.join(' AND ')}`
    if (query?.sort) {
      const column = this.column(query.sort.field)
      const { order } = query.sort
      if (order !== 'asc' && order !== 'desc') throw new Error('Invalid repository sort order')
      text += ` ORDER BY t.${column} ${order === 'asc' ? 'ASC NULLS FIRST' : 'DESC NULLS LAST'}`
      if (column !== this.key) text += `, t.${this.key} ASC`
    } else if (query?.pagination) {
      text += ` ORDER BY t.${this.key} ASC`
    }
    if (query?.pagination) {
      const { page, perPage } = query.pagination
      const offset = (page - 1) * perPage
      if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(perPage) || perPage < 1 || !Number.isSafeInteger(offset)) {
        throw new Error('Invalid repository pagination')
      }
      text += ` LIMIT ${bind(perPage)} OFFSET ${bind(offset)}`
    }
    return { text, values }
  }

  readByKeys(keys: readonly string[], select?: readonly Key<T>[]): SqlQuery {
    return {
      text: `SELECT ${this.projection(select)} FROM ${this.table} AS t WHERE t.${this.key} = ANY($1)`,
      values: [keys.map(filterValue)],
    }
  }

  insert(rows: readonly Record<string, unknown>[]): SqlQuery {
    const values: unknown[] = []
    const tuples = rows.map((row) => {
      for (const field of Object.keys(row)) this.column(field)
      return `(${this.fields.map((field) => `$${values.push(row[field])}`).join(', ')})`
    })
    return {
      text: `INSERT INTO ${this.table} (${this.fields.map((field) => this.column(field)).join(', ')}) VALUES ${tuples.join(', ')}`,
      values,
    }
  }

  update(key: string, patch: Readonly<Record<string, unknown>>): SqlQuery {
    const values: unknown[] = [key.trim()]
    const assignments = Object.entries(patch).map(([field, value]) => `${this.column(field)} = $${values.push(value)}`)
    const where = `t.${this.key} = $1`
    return {
      text: assignments.length === 0
        ? `SELECT ${this.projection()} FROM ${this.table} AS t WHERE ${where}`
        : `UPDATE ${this.table} AS t SET ${assignments.join(', ')} WHERE ${where} RETURNING ${this.projection()}`,
      values,
    }
  }

  delete(key: string): SqlQuery {
    return {
      text: `DELETE FROM ${this.table} AS t WHERE t.${this.key} = $1 RETURNING ${this.projection()}`,
      values: [key.trim()],
    }
  }
}

export const transactionQueries = {
  begin: { text: 'BEGIN', values: [] },
  commit: { text: 'COMMIT', values: [] },
  rollback: { text: 'ROLLBACK', values: [] },
} satisfies Record<string, SqlQuery>
