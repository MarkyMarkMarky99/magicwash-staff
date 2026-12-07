import { createHash, randomBytes } from 'node:crypto'
import { readCredentials, upsertCredentials } from '../../sheets/Credentials/Credentials.repository.js'
import type { CredentialsRow } from '../../sheets/Credentials/Credentials.db-contract.js'
import { formatBangkokTimestamp } from '../utils/bangkok-timestamp.js'

const CACHE_TTL_MS = 60_000
let cached: { rows: CredentialsRow[]; expiresAt: number } | undefined
let inFlight: Promise<CredentialsRow[]> | undefined
let issuance: Promise<unknown> = Promise.resolve()

export function hashStaffKey(key: string): string {
  return createHash('sha256').update(key).digest('hex')
}

async function getCredentials(): Promise<CredentialsRow[]> {
  if (cached && Date.now() < cached.expiresAt) return cached.rows
  if (!inFlight) {
    const pending = readCredentials().then((rows) => {
      if (inFlight === pending) cached = { rows, expiresAt: Date.now() + CACHE_TTL_MS }
      return rows
    }).finally(() => {
      if (inFlight === pending) inFlight = undefined
    })
    inFlight = pending
  }
  return inFlight
}

export async function findStaffIdByKeyHash(hash: string): Promise<string | undefined> {
  return (await getCredentials()).find((row) => row.KeyHash === hash)?.StaffId
}

export async function findStaffKeyHash(staffId: string): Promise<string | undefined> {
  return (await getCredentials()).find((row) => row.StaffId.toLowerCase() === staffId.toLowerCase())?.KeyHash
}

export function issueStaffKey(staffId: string, issuedBy: string): Promise<string> {
  const pending = issuance.then(async () => {
    const key = `MWK-${randomBytes(32).toString('base64url')}`
    try {
      await upsertCredentials({
        StaffId: staffId, KeyHash: hashStaffKey(key),
        IssuedAt: formatBangkokTimestamp(new Date()), IssuedBy: issuedBy,
      })
    } finally {
      cached = undefined
      inFlight = undefined
    }
    return key
  })
  issuance = pending.then(() => undefined, () => undefined)
  return pending
}
