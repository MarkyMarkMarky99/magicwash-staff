import type { Pool, PoolClient } from 'pg'
import { ApiError } from '../../http/api-error.js'
import { WriteRejectedError, WriteTransportError } from '../write-errors.js'
import { isServerRejection, sqlState } from './sql-errors.js'

export async function inTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  let client: PoolClient
  try {
    client = await pool.connect()
  } catch {
    throw new WriteRejectedError('TRANSACTION', 'Could not connect to Postgres.')
  }

  let discard = true
  try {
    await client.query('BEGIN')
  } catch {
    client.release(discard)
    throw new WriteRejectedError('TRANSACTION', 'Could not begin a Postgres transaction.')
  }

  try {
    let result: T
    try {
      result = await work(client)
    } catch (error) {
      try {
        await client.query('ROLLBACK')
        discard = false
      } catch {
        discard = true
      }
      if (error instanceof ApiError || error instanceof WriteRejectedError) throw error
      throw new WriteRejectedError('TRANSACTION', 'Postgres work did not commit (' + sqlState(error) + ').')
    }

    try {
      const commit = await client.query('COMMIT')
      discard = false
      if (commit.command === 'COMMIT') return result
    } catch (error) {
      if (!isServerRejection(error)) throw new WriteTransportError('TRANSACTION', 'Postgres commit outcome is unknown.')
    }
    throw new WriteRejectedError('TRANSACTION', 'Postgres rejected the commit.')
  } finally {
    client.release(discard)
  }
}

export async function lockTransaction(client: PoolClient, key: string): Promise<void> {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key])
}
