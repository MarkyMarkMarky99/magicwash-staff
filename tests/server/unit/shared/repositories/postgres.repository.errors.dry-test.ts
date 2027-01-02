import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { getPostgresPool } from '../../../../../server/shared/repositories/postgres/pool.js'
import { PostgresRepository } from '../../../../../server/shared/repositories/postgres/postgres.repository.js'
import {
  DuplicatePrimaryKeyError, WriteRejectedError, WriteTransportError,
} from '../../../../../server/shared/repositories/write-errors.js'
import {
  DuplicatePrimaryKeyError as LegacyDuplicatePrimaryKeyError,
  WriteRejectedError as LegacyWriteRejectedError,
  WriteTransportError as LegacyWriteTransportError,
} from '../../../../../server/shared/repositories/sheets-api.client.js'
import { contract, now, type Appointment } from './postgres-test-helper.js'

const secret = 'postgres://sensitive-url sensitive-value'
const transport = Object.assign(new Error(secret), { code: 'ECONNRESET' })
const check = Object.assign(new Error(secret), { code: '23514', severity: 'ERROR' })
const duplicate = Object.assign(new Error(secret), { code: '23505', severity: 'ERROR', constraint: 'Appointments_pkey' })

function fixture(failures: ReadonlyMap<string, Error>) {
  const calls: string[] = []
  const releases: boolean[] = []
  const pool = {
    connect: async () => {
      calls.push('connect')
      if (failures.has('connect')) throw failures.get('connect')
      return {
        query: async (query: { text: string; values: unknown[] }) => {
          const command = query.text.split(' ')[0]
          calls.push(command)
          if (failures.has(command)) throw failures.get(command)
          return { command, rows: [{ AppointmentID: query.values[0] }] }
        },
        release: (discard: boolean) => releases.push(discard),
      }
    },
  } as unknown as Pool
  return { repository: new PostgresRepository<Appointment>({ contract, pool: () => pool, now }), calls, releases }
}

async function run() {
  assert.equal(WriteRejectedError, LegacyWriteRejectedError)
  assert.equal(WriteTransportError, LegacyWriteTransportError)
  assert.equal(DuplicatePrimaryKeyError, LegacyDuplicatePrimaryKeyError)

  for (const scenario of [
    { failures: [['connect', transport]], expected: WriteRejectedError, calls: ['connect'], releases: [] },
    { failures: [['BEGIN', transport]], expected: WriteRejectedError, calls: ['connect', 'BEGIN'], releases: [true] },
    { failures: [['UPDATE', check]], expected: WriteRejectedError, calls: ['connect', 'BEGIN', 'UPDATE', 'ROLLBACK'], releases: [false] },
    { failures: [['UPDATE', transport]], expected: WriteRejectedError, calls: ['connect', 'BEGIN', 'UPDATE', 'ROLLBACK'], releases: [false] },
    { failures: [['UPDATE', transport], ['ROLLBACK', transport]], expected: WriteTransportError, calls: ['connect', 'BEGIN', 'UPDATE', 'ROLLBACK'], releases: [true] },
    { failures: [['COMMIT', transport], ['ROLLBACK', transport]], expected: WriteTransportError, calls: ['connect', 'BEGIN', 'UPDATE', 'COMMIT', 'ROLLBACK'], releases: [true] },
    { failures: [['COMMIT', transport]], expected: WriteTransportError, calls: ['connect', 'BEGIN', 'UPDATE', 'COMMIT', 'ROLLBACK'], releases: [true] },
    { failures: [['COMMIT', check]], expected: WriteRejectedError, calls: ['connect', 'BEGIN', 'UPDATE', 'COMMIT', 'ROLLBACK'], releases: [false] },
  ] as const) {
    const { repository, calls, releases } = fixture(new Map<string, Error>(scenario.failures))
    await assert.rejects(repository.updateMany([{ keyValue: secret, patch: { Notes: secret } }]), (error: Error) => {
      assert.ok(error instanceof scenario.expected)
      assert.doesNotMatch(error.message, /sensitive|postgres:\/\//)
      return true
    })
    assert.deepEqual(calls, scenario.calls)
    assert.deepEqual(releases, scenario.releases)
  }
  console.log('ok - 8 transaction failure scenarios including uncertain commit and client release')

  for (const [error, expected, discard] of [
    [transport, WriteTransportError, true], [duplicate, DuplicatePrimaryKeyError, false], [check, WriteRejectedError, false],
  ] as const) {
    const { repository, calls, releases } = fixture(new Map([['INSERT', error]]))
    await assert.rejects(repository.append({ AppointmentID: secret }), (received: Error) => {
      assert.ok(received instanceof expected)
      assert.doesNotMatch(received.message, /sensitive|postgres:\/\//)
      return true
    })
    assert.deepEqual(calls, ['connect', 'INSERT'])
    assert.deepEqual(releases, [discard])
  }
  const readFailure = new PostgresRepository<Appointment>({
    contract, now, pool: () => ({ query: async () => { throw check } }) as unknown as Pool,
  })
  await assert.rejects(readFailure.read(), { message: 'Postgres read failed (23514)' })
  const unconfigured = new PostgresRepository<Appointment>({
    contract, now, pool: () => { throw new Error('Missing environment variable SUPABASE_DB_URL') },
  })
  await assert.rejects(unconfigured.read(), /SUPABASE_DB_URL/)
  await assert.rejects(unconfigured.append({ AppointmentID: 'a' }), /SUPABASE_DB_URL/)
  console.log('ok - 3 single-write failure scenarios with sanitized errors and no retry')

  const originalUrl = process.env.SUPABASE_DB_URL
  const originalCa = process.env.SUPABASE_DB_CA
  try {
    delete process.env.SUPABASE_DB_URL
    delete process.env.SUPABASE_DB_CA
    assert.throws(getPostgresPool, /SUPABASE_DB_URL/)
    process.env.SUPABASE_DB_URL = 'postgresql://fake:synthetic@localhost/db?sslmode=disable&sslrootcert=skip&statement_timeout=0'
    assert.throws(getPostgresPool, /SUPABASE_DB_CA/)
    process.env.SUPABASE_DB_CA = 'synthetic-ca'
    const pool = getPostgresPool()
    assert.equal(getPostgresPool(), pool)
    assert.deepEqual(pool.options.ssl, { ca: 'synthetic-ca', rejectUnauthorized: true })
    assert.equal(new URL(pool.options.connectionString!).search, '')
    assert.equal(pool.options.max, 2)
    assert.equal(pool.options.connectionTimeoutMillis, 3_000)
    assert.equal(pool.options.idleTimeoutMillis, 10_000)
    assert.equal(pool.options.statement_timeout, 5_000)
    assert.equal(pool.options.lock_timeout, 2_000)
    assert.ok(pool.listenerCount('error') > 0)
    await pool.end()
  } finally {
    if (originalUrl === undefined) delete process.env.SUPABASE_DB_URL
    else process.env.SUPABASE_DB_URL = originalUrl
    if (originalCa === undefined) delete process.env.SUPABASE_DB_CA
    else process.env.SUPABASE_DB_CA = originalCa
  }
  console.log('ok - lazy pool configuration and enforced TLS options')
  console.log('passed - 3 Postgres error and pool dry-test groups')
}

run().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
