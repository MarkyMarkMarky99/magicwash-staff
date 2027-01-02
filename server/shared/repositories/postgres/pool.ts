import pg from 'pg'
import type { Pool } from 'pg'

let pool: Pool | undefined

function requireSetting(name: 'SUPABASE_DB_URL' | 'SUPABASE_DB_CA'): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Missing environment variable ${name}`)
  return value
}

export function getPostgresPool(): Pool {
  if (pool) return pool

  const connectionString = requireSetting('SUPABASE_DB_URL')
  const ca = requireSetting('SUPABASE_DB_CA')
  let url: URL
  try {
    url = new URL(connectionString)
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) throw new Error()
    url.search = ''
    for (const value of [url.username, url.password, url.pathname]) decodeURIComponent(value)
  } catch {
    throw new Error('Invalid SUPABASE_DB_URL')
  }

  pool = new pg.Pool({
    connectionString: url.toString(),
    ssl: { ca: ca.replaceAll('\\n', '\n'), rejectUnauthorized: true },
    max: 2,
    connectionTimeoutMillis: 3_000,
    idleTimeoutMillis: 10_000,
    statement_timeout: 5_000,
    lock_timeout: 2_000,
  })
  pool.on('error', () => console.error('Idle Postgres client error'))
  return pool
}
