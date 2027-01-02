import type { PoolClient, Pool } from 'pg'
import { ApiError } from '../http/api-error.js'
import { getPostgresPool } from './postgres/pool.js'
import { inTransaction, lockTransaction } from './postgres/transaction.js'

export const LINE_ACCOUNT_KEY = '@990pnufi'
export const LINE_USER_ID = /^U[0-9a-f]{32}$/
export const CUSTOMER_REGISTRATION_ACTOR = 'customer-app'
const BACKFILL_ACTOR = 'customer-login-backfill'
const activeScope = "platform = 'line' AND account_key = $1 AND deleted_at IS NULL AND status IN ('pending', 'verified')"

const legacyCandidatesSql = `
      SELECT "CustomerID" AS "customerId", btrim("Line") AS "lineId",
        coalesce(lower(btrim("UpdatedBy")) = 'liff' AND nullif(btrim("UpdatedAt"), '') IS NULL, false) AS eligible,
        count(*) OVER (PARTITION BY btrim("Line")) > 1 AS shared
      FROM sheets_current."Customers"
      WHERE _removed_at IS NULL AND nullif(btrim("DeletedAt"), '') IS NULL AND btrim("Line") ~ '^U[0-9a-f]{32}$'
    `

interface Identity {
  id: string
  platform_user_id: string
  person_id: string | null
  customer_id: string | null
  status: 'pending' | 'verified'
}

export interface CustomerIdentity {
  id: string
  lineUserId: string
  customerId: string | null
  canRegister: boolean
}

interface LegacyCandidate {
  customerId: string
  lineId: string
  eligible: boolean
  shared: boolean
}

interface BackfillOptions {
  write: boolean
  cutover: boolean
  confirmedBy?: string
}

type ReviewReason = 'legacy_binding_changed' | 'shared_line_id' | 'revoked_or_deleted_history' | 'inactive_person'
  | 'identity_names_another_customer' | 'inconsistent_verified_identity' | 'unassigned_pending_identity'
  | 'cutover_requires_confirmation' | 'updated_or_unknown_origin' | 'customer_already_has_another_person'

type BackfillResult =
  | { status: 'eligible' | 'verified' | 'already_verified' }
  | { status: 'review'; reason: ReviewReason }

export class CustomerIdentityRepository {
  constructor(private readonly pool: () => Pool = getPostgresPool) {}

  async resolve(id: string, connection: Pick<PoolClient, 'query'> = this.pool()): Promise<CustomerIdentity | null> {
    const { rows: [row] } = await connection.query<{
      id: string
      platform_user_id: string
      live_customer_id: string | null
      can_register: boolean
    }>(`
      SELECT i.id, i.platform_user_id, c."CustomerID" AS live_customer_id,
        i.status = 'pending' AND i.customer_id IS NULL AND NOT EXISTS (
          SELECT 1 FROM sheets_current."Customers" legacy
          WHERE legacy._removed_at IS NULL AND nullif(btrim(legacy."DeletedAt"), '') IS NULL
            AND lower(btrim(legacy."Line")) = lower(i.platform_user_id)
        ) AS can_register
      FROM ops.customer_identities i
      LEFT JOIN sheets_current."Customers" c ON i.status = 'verified' AND c."CustomerID" = i.customer_id
        AND c._removed_at IS NULL AND nullif(btrim(c."DeletedAt"), '') IS NULL
      WHERE i.platform = 'line' AND i.account_key = $1 AND i.id = $2 AND i.deleted_at IS NULL
        AND i.status IN ('pending', 'verified')
    `, [LINE_ACCOUNT_KEY, id])
    return row ? {
      id: row.id,
      lineUserId: row.platform_user_id,
      customerId: row.live_customer_id,
      canRegister: row.can_register,
    } : null
  }

  async signIn(lineUserId: string): Promise<CustomerIdentity> {
    return inTransaction(this.pool(), async (client) => {
      await this.lockAccount(client, lineUserId)
      let id = (await this.findActive(client, lineUserId))?.id
      if (!id) {
        const personId = await this.createPerson(client, null, CUSTOMER_REGISTRATION_ACTOR)
        const { rows: [identity] } = await client.query<{ id: string }>(
          "INSERT INTO ops.customer_identities (platform, account_key, platform_user_id, person_id, created_by, updated_by) " +
          "VALUES ('line', $1, $2, $3, $4, $4) RETURNING id",
          [LINE_ACCOUNT_KEY, lineUserId, personId, CUSTOMER_REGISTRATION_ACTOR],
        )
        id = identity!.id
      }
      const identity = await this.resolve(id, client)
      if (!identity) throw ApiError.unauthorized()
      return identity
    })
  }

  async register<T>(identity: CustomerIdentity, customerId: string, phone: string, label: string,
    saveCustomer: (client: PoolClient) => Promise<T>): Promise<T> {
    return inTransaction(this.pool(), async (client) => {
      await this.lockAccount(client, identity.lineUserId)
      await lockTransaction(client, 'customer-registration:phone:' + phone)
      await lockTransaction(client, 'customer-registration:label:' + label.trim().toLowerCase())
      const row = await this.findActive(client, identity.lineUserId)
      if (!row || row.id !== identity.id) throw ApiError.unauthorized()
      if (row.status !== 'pending' || row.customer_id !== null) throw ApiError.conflict('Contact the shop to register')
      if (!(await this.resolve(row.id, client))?.canRegister) throw ApiError.forbidden('Contact the shop to register')
      if (row.person_id && (await this.personCustomer(client, row.person_id)) !== null) {
        throw ApiError.conflict('Contact the shop to register')
      }
      const saved = await saveCustomer(client)
      await this.verify(client, row, customerId, CUSTOMER_REGISTRATION_ACTOR, 'line_app_registration', 'verified_line_login_new_customer')
      return saved
    })
  }

  async candidates(customerIds?: readonly string[]): Promise<LegacyCandidate[]> {
    const { rows } = await this.pool().query<LegacyCandidate>(
      'SELECT * FROM (' + legacyCandidatesSql + ') candidates ' +
      'WHERE ($1::text[] IS NULL OR "customerId" = ANY($1)) ORDER BY "customerId"', [customerIds ?? null],
    )
    return rows
  }

  async backfill(candidate: LegacyCandidate, { write, cutover, confirmedBy }: BackfillOptions): Promise<BackfillResult> {
    return inTransaction(this.pool(), async (client) => {
      await this.lockAccount(client, candidate.lineId)
      const { rows: [current] } = await client.query<LegacyCandidate>(
        'SELECT * FROM (' + legacyCandidatesSql + ') candidates WHERE "customerId" = $1', [candidate.customerId],
      )
      if (!current || current.lineId !== candidate.lineId) return { status: 'review', reason: 'legacy_binding_changed' }
      if (current.shared) return { status: 'review', reason: 'shared_line_id' }

      const row = await this.findActive(client, current.lineId)
      const history = await client.query(
        "SELECT 1 FROM ops.customer_identities WHERE platform = 'line' AND account_key = $1 AND platform_user_id = $2 " +
        "AND (status = 'revoked' OR deleted_at IS NOT NULL)", [LINE_ACCOUNT_KEY, current.lineId],
      )
      if (history.rows.length) return { status: 'review', reason: 'revoked_or_deleted_history' }
      const personCustomer = row?.person_id ? await this.personCustomer(client, row.person_id) : null
      if (personCustomer === undefined) return { status: 'review', reason: 'inactive_person' }
      if ((row && row.customer_id !== null && row.customer_id !== current.customerId)
        || (personCustomer !== null && personCustomer !== current.customerId)) {
        return { status: 'review', reason: 'identity_names_another_customer' }
      }
      if (row?.status === 'verified') {
        return row.customer_id === current.customerId && (!row.person_id || personCustomer === current.customerId)
          ? { status: 'already_verified' } : { status: 'review', reason: 'inconsistent_verified_identity' }
      }
      if (!confirmedBy) {
        if (row && row.customer_id === null) return { status: 'review', reason: 'unassigned_pending_identity' }
        if (cutover) return { status: 'review', reason: 'cutover_requires_confirmation' }
        if (!current.eligible) return { status: 'review', reason: 'updated_or_unknown_origin' }
      }
      if (row?.person_id && personCustomer === null
        && await this.findPersonForCustomer(client, current.customerId)) {
        return { status: 'review', reason: 'customer_already_has_another_person' }
      }
      if (!write) return { status: 'eligible' }

      const actor = confirmedBy ?? BACKFILL_ACTOR
      const method = confirmedBy ? 'legacy_confirmed_by_staff' : 'legacy_carried_over_unverified'
      const basis = confirmedBy ? 'staff_confirmed_legacy_review' : 'unchanged_liff_registration'
      if (row) {
        await this.verify(client, row, current.customerId, actor, method, basis)
      } else {
        const personId = await this.personForCustomer(client, current.customerId, actor)
        await client.query(`
          INSERT INTO ops.customer_identities (platform, account_key, platform_user_id, person_id, customer_id,
            status, verified_at, verified_by, verification_method, verification_basis, created_by, updated_by)
          VALUES ('line', $1, $2, $3, $4, 'verified', now(), $5, $6, $7, $5, $5)
        `, [LINE_ACCOUNT_KEY, current.lineId, personId, current.customerId, actor, method, basis])
      }
      return { status: 'verified' }
    })
  }

  private lockAccount(client: PoolClient, lineUserId: string) {
    return lockTransaction(client, 'ops.person-identity:line:' + LINE_ACCOUNT_KEY + ':' + lineUserId)
  }

  private async findActive(client: PoolClient, lineUserId: string) {
    const { rows } = await client.query<Identity>(
      'SELECT id, platform_user_id, person_id, customer_id, status FROM ops.customer_identities WHERE ' +
      activeScope + ' AND platform_user_id = $2 FOR UPDATE', [LINE_ACCOUNT_KEY, lineUserId],
    )
    return rows[0]
  }

  private async personCustomer(client: PoolClient, personId: string) {
    const { rows } = await client.query<{ customer_id: string | null }>(
      'SELECT customer_id FROM ops.persons WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [personId],
    )
    return rows[0]?.customer_id ?? (rows.length ? null : undefined)
  }

  private async createPerson(client: PoolClient, customerId: string | null, actor: string) {
    const { rows } = await client.query<{ id: string }>(
      'INSERT INTO ops.persons (customer_id, created_by, updated_by) VALUES ($1, $2, $2) RETURNING id',
      [customerId, actor],
    )
    return rows[0]!.id
  }

  private async findPersonForCustomer(client: PoolClient, customerId: string) {
    await lockTransaction(client, 'customer-person:' + customerId)
    const { rows } = await client.query<{ id: string }>(
      'SELECT id FROM ops.persons WHERE customer_id = $1 AND deleted_at IS NULL FOR UPDATE', [customerId],
    )
    return rows[0]?.id
  }

  private async personForCustomer(client: PoolClient, customerId: string, actor: string) {
    return await this.findPersonForCustomer(client, customerId) ?? this.createPerson(client, customerId, actor)
  }

  private async verify(client: PoolClient, row: Identity, customerId: string, actor: string, method: string, basis: string) {
    const personId = row.person_id ?? await this.personForCustomer(client, customerId, actor)
    if (row.person_id) {
      await client.query(
        'UPDATE ops.persons SET customer_id = $1, updated_by = $2 WHERE id = $3 AND customer_id IS NULL',
        [customerId, actor, personId],
      )
    }
    const updated = await client.query(`
      UPDATE ops.customer_identities SET person_id = $1, customer_id = $2, status = 'verified',
        verified_at = now(), verified_by = $3, updated_by = $3, verification_method = $4, verification_basis = $5
      WHERE id = $6 AND status = 'pending' AND deleted_at IS NULL
    `, [personId, customerId, actor, method, basis, row.id])
    if (updated.rowCount !== 1) throw ApiError.conflict('Customer identity did not verify')
  }
}

export const customerIdentities = new CustomerIdentityRepository()
