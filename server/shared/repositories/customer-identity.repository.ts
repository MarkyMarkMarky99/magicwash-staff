import type { PoolClient, Pool } from 'pg'
import { ApiError } from '../http/api-error.js'
import { getPostgresPool } from './postgres/pool.js'
import { inTransaction, lockTransaction } from './postgres/transaction.js'

export const LINE_ACCOUNT_KEY = '@990pnufi'
export const LINE_USER_ID = /^U[0-9a-f]{32}$/
export const CUSTOMER_REGISTRATION_ACTOR = 'customer-app'
const BACKFILL_ACTOR = 'customer-login-backfill'
const liveCustomers = '"DeletedAt" IS NULL AND _removed_at IS NULL'
const activeIdentity = "deleted_at IS NULL AND status IN ('pending', 'verified')"
const verifiedIdentity = "deleted_at IS NULL AND status = 'verified'"
const phoneDigits = `regexp_replace(coalesce("Phone", ''), '[^0-9]', '', 'g')`
const profileNote = "deleted_at IS NULL AND order_id IS NULL AND sensitivity = 'general' AND tags @> ARRAY['profile']"

function lineRegistrationHeld(userId: string, accountKey: string) {
  return `EXISTS (
    SELECT 1 FROM sheets_current."Customers" legacy
    WHERE legacy._removed_at IS NULL AND nullif(btrim(legacy."DeletedAt"), '') IS NULL
      AND lower(btrim(legacy."Line")) = lower(${userId})
  ) OR EXISTS (
    SELECT 1 FROM app_data.customer_link_requests request
    WHERE request.platform = 'line' AND request.account_key = ${accountKey}
      AND request.platform_user_id = ${userId} AND request.status = 'open'
  ) OR EXISTS (
    SELECT 1 FROM ops.customer_identities previous
    WHERE previous.platform = 'line' AND previous.account_key = ${accountKey}
      AND previous.platform_user_id = ${userId} AND previous.customer_id IS NOT NULL
  )`
}

export const MESSENGER_ACCOUNT_KEY = '109833955121098'
export type LinkPlatform = 'line' | 'facebook_messenger'
export type LinkVerification = 'called_phone' | 'known_chat'
export interface LinkAccount {
  platform: LinkPlatform
  accountKey: string
  userId: string
}

export interface LinkRequest {
  id: string
  identity_id: string
  platform: LinkPlatform
  account_key: string
  platform_user_id: string
  phone: string
  name: string | null
  status: 'open' | 'approved' | 'rejected'
  created_at: Date
  decided_at: Date | null
  decided_by: string | null
  customer_id: string | null
  telegram_message_id: string | null
  telegram_customer_id: string | null
}

interface LinkedAccount {
  id: string
  platform: string
  accountKey: string
  userId: string
  customerId: string
  verifiedAt: string
  verifiedBy: string
  verificationMethod: string
}

function lineAccount(userId: string): LinkAccount {
  return { platform: 'line', accountKey: LINE_ACCOUNT_KEY, userId }
}

function requestAccount(request: LinkRequest): LinkAccount {
  return { platform: request.platform, accountKey: request.account_key, userId: request.platform_user_id }
}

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

export interface MagicCustomerIdentity {
  id: string
  customerId: string
  canRegister: false
  bindingVersion: string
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

  async createMagicLink(account: LinkAccount, hash: string) {
    const result = await this.pool().query(`
      INSERT INTO app_data.customer_magic_links (code_hash, identity_id, binding_version)
      SELECT $4, i.id, i.binding_version
      FROM ops.customer_identities i JOIN app_data."Customers" c ON c."CustomerID" = i.customer_id
      WHERE i.platform = $1 AND i.account_key = $2 AND i.platform_user_id = $3
        AND i.status = 'verified' AND i.deleted_at IS NULL AND c."DeletedAt" IS NULL AND c._removed_at IS NULL
    `, [account.platform, account.accountKey, account.userId, hash])
    return result.rowCount === 1
  }

  async exchangeMagicLink<T>(hash: string, issueToken: (id: string, version: string) => Promise<T>) {
    return inTransaction(this.pool(), async client => {
      const { rows: [binding] } = await client.query<{ id: string; binding_version: string }>(`
        SELECT i.id, i.binding_version
        FROM app_data.customer_magic_links l
        JOIN ops.customer_identities i ON i.id = l.identity_id AND i.binding_version = l.binding_version
        JOIN app_data."Customers" c ON c."CustomerID" = i.customer_id
        WHERE l.code_hash = $1 AND l.used_at IS NULL AND l.expires_at > clock_timestamp()
          AND i.status = 'verified' AND i.deleted_at IS NULL AND c."DeletedAt" IS NULL AND c._removed_at IS NULL
        FOR UPDATE OF i
      `, [hash])
      if (!binding) return null
      const result = await client.query(`
        UPDATE app_data.customer_magic_links SET used_at = clock_timestamp()
        WHERE code_hash = $1 AND used_at IS NULL AND expires_at > clock_timestamp()
      `, [hash])
      if (result.rowCount !== 1) return null
      return issueToken(binding.id, binding.binding_version)
    })
  }

  async resolveMagicLink(id: string, bindingVersion: string, connection: Pick<PoolClient, 'query'> = this.pool()):
    Promise<MagicCustomerIdentity | null> {
    const { rows: [row] } = await connection.query<{ customer_id: string }>(`
      SELECT i.customer_id FROM ops.customer_identities i
      JOIN app_data."Customers" c ON c."CustomerID" = i.customer_id
      WHERE i.id = $1 AND i.binding_version = $2 AND i.status = 'verified' AND i.deleted_at IS NULL
        AND c."DeletedAt" IS NULL AND c._removed_at IS NULL
    `, [id, bindingVersion])
    return row ? { id, customerId: row.customer_id, canRegister: false, bindingVersion } : null
  }

  async customerCode(customerId: string) {
    const { rows: [customer] } = await this.pool().query<{ CustomerIndex: string | null }>(
      'SELECT "CustomerIndex" FROM app_data."Customers" WHERE "CustomerID" = $1', [customerId],
    )
    return customer?.CustomerIndex ?? null
  }

  async resolve(id: string, connection: Pick<PoolClient, 'query'> = this.pool()): Promise<CustomerIdentity | null> {
    return this.resolveLineIdentity('id', id, connection)
  }

  async lineCardAccount(userId: string) {
    const connection = this.pool()
    const identity = await this.resolveLineIdentity('platform_user_id', userId, connection)
    if (identity) return { identity, held: !identity.customerId && !identity.canRegister }
    const { rows: [row] } = await connection.query<{ held: boolean }>(`
      SELECT ${lineRegistrationHeld('$2', '$1')} AS held
    `, [LINE_ACCOUNT_KEY, userId])
    return { identity, held: Boolean(row?.held) }
  }

  private async resolveLineIdentity(key: 'id' | 'platform_user_id', value: string, connection: Pick<PoolClient, 'query'>):
    Promise<CustomerIdentity | null> {
    const { rows: [row] } = await connection.query<{
      id: string
      platform_user_id: string
      live_customer_id: string | null
      can_register: boolean
    }>(`
      SELECT i.id, i.platform_user_id, c."CustomerID" AS live_customer_id,
        i.status = 'pending' AND i.customer_id IS NULL
          AND NOT (${lineRegistrationHeld('i.platform_user_id', '$1')})
          AND NOT EXISTS (
            SELECT 1 FROM ops.persons p WHERE p.id = i.person_id
              AND (p.customer_id IS NOT NULL OR p.deleted_at IS NOT NULL)
          ) AS can_register
      FROM ops.customer_identities i
      LEFT JOIN sheets_current."Customers" c ON i.status = 'verified' AND c."CustomerID" = i.customer_id
        AND c._removed_at IS NULL AND nullif(btrim(c."DeletedAt"), '') IS NULL
      WHERE i.platform = 'line' AND i.account_key = $1 AND i.${key} = $2 AND i.deleted_at IS NULL
        AND i.status IN ('pending', 'verified')
    `, [LINE_ACCOUNT_KEY, value])
    return row ? {
      id: row.id,
      lineUserId: row.platform_user_id,
      customerId: row.live_customer_id,
      canRegister: row.can_register,
    } : null
  }

  async signIn(lineUserId: string): Promise<CustomerIdentity> {
    return inTransaction(this.pool(), async (client) => {
      await this.lockAccount(client, lineAccount(lineUserId))
      const account = lineAccount(lineUserId)
      const id = (await this.findActive(client, account))?.id
        ?? (await this.createPending(client, account)).id
      const identity = await this.resolve(id, client)
      if (!identity) throw ApiError.unauthorized()
      return identity
    })
  }

  async register<T>(identity: CustomerIdentity, customerId: string, phone: string, label: string,
    saveCustomer: (client: PoolClient) => Promise<T>): Promise<T> {
    return inTransaction(this.pool(), async (client) => {
      await this.lockAccount(client, lineAccount(identity.lineUserId))
      await lockTransaction(client, 'customer-registration:phone:' + phone)
      await lockTransaction(client, 'customer-registration:label:' + label.trim().toLowerCase())
      const row = await this.findActive(client, lineAccount(identity.lineUserId))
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
      await this.lockAccount(client, lineAccount(candidate.lineId))
      const { rows: [current] } = await client.query<LegacyCandidate>(
        'SELECT * FROM (' + legacyCandidatesSql + ') candidates WHERE "customerId" = $1', [candidate.customerId],
      )
      if (!current || current.lineId !== candidate.lineId) return { status: 'review', reason: 'legacy_binding_changed' }
      if (current.shared) return { status: 'review', reason: 'shared_line_id' }

      const row = await this.findActive(client, lineAccount(current.lineId))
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

  async openLinkRequest(account: LinkAccount, phone: string, name: string | null, expectedIdentityId?: string, fromRegistration = false) {
    return inTransaction(this.pool(), async (client) => {
      await this.lockAccount(client, account)
      let identity = await this.findActive(client, account)
      if (fromRegistration && (!identity || identity.id !== expectedIdentityId
        || !(await this.resolve(identity.id, client))?.canRegister)) return null
      if (expectedIdentityId && identity?.id !== expectedIdentityId) throw ApiError.unauthorized()
      if (identity?.status === 'verified') return null
      const scope = [account.platform, account.accountKey, account.userId]
      const { rows: [limit] } = await client.query<{ limited: boolean }>(`
        SELECT count(*) FILTER (WHERE created_at >=
          date_trunc('day', now() AT TIME ZONE 'Asia/Bangkok') AT TIME ZONE 'Asia/Bangkok') >= 3
          OR coalesce(bool_or(status = 'open'), false) AS limited
        FROM app_data.customer_link_requests
        WHERE platform = $1 AND account_key = $2 AND platform_user_id = $3
      `, scope)
      if (limit?.limited) return null
      identity ??= await this.createPending(client, account)
      const { rows: [request] } = await client.query<LinkRequest>(`
        INSERT INTO app_data.customer_link_requests (platform, account_key, platform_user_id, identity_id, phone, name)
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING *
      `, [...scope, identity.id, phone, name])
      return request!
    })
  }

  async linkRequest(id: string): Promise<LinkRequest> {
    const { rows: [request] } = await this.pool().query<LinkRequest>(
      'SELECT * FROM app_data.customer_link_requests WHERE id = $1', [id],
    )
    if (!request) throw ApiError.notFound()
    return request
  }

  async openLinkRequests() {
    const { rows } = await this.pool().query<LinkRequest & { prospect_profile: string | null }>(`
      SELECT r.*, (SELECT content FROM ops.customer_notes WHERE source_identity_id = r.identity_id
        AND customer_id IS NULL AND ${profileNote} LIMIT 1) AS prospect_profile
      FROM app_data.customer_link_requests r WHERE status = 'open' ORDER BY created_at DESC, id
    `)
    return rows
  }

  async linkMatches(phones: readonly string[], includeProfiles = false) {
    const { rows } = await this.pool().query<{
      customerId: string; customerCode: string; customerName: string; phone: string; hasProfile: boolean
      profile: string | null
    }>(`
      SELECT "CustomerID" AS "customerId", coalesce("CustomerIndex", '') AS "customerCode",
        coalesce("CustomerName", '') AS "customerName", ${phoneDigits} AS phone,
        profile.content IS NOT NULL AS "hasProfile", CASE WHEN $2 THEN profile.content END AS profile
      FROM app_data."Customers"
      LEFT JOIN LATERAL (SELECT content FROM ops.customer_notes
        WHERE customer_id = "CustomerID" AND ${profileNote} LIMIT 1) profile ON true
      WHERE ${liveCustomers} AND ${phoneDigits} = ANY($1)
      ORDER BY "CustomerIndex", "CustomerID"
    `, [phones, includeProfiles])
    return rows
  }

  async linkedAccounts(customerIds: readonly string[]) {
    const { rows } = await this.pool().query<LinkedAccount>(`
      SELECT id, platform, account_key AS "accountKey", platform_user_id AS "userId",
        customer_id AS "customerId", verified_at::text AS "verifiedAt",
        verified_by AS "verifiedBy", verification_method AS "verificationMethod"
      FROM ops.customer_identities WHERE customer_id = ANY($1) AND ${verifiedIdentity}
      ORDER BY verified_at, id
    `, [customerIds])
    return rows
  }

  async decideLink(request: LinkRequest, staffId: string,
    approval?: { customerId: string; verificationMethod: LinkVerification; requireSoleMatch: boolean }) {
    return inTransaction(this.pool(), async (client) => {
      const account = requestAccount(request)
      await this.lockAccount(client, account)
      const { rows: [current] } = await client.query<LinkRequest>(
        'SELECT * FROM app_data.customer_link_requests WHERE id = $1 FOR UPDATE', [request.id],
      )
      if (!current || current.status !== 'open') throw ApiError.conflict('Link request is already decided')
      if (approval) {
        await this.approveLink(client, account, current, staffId,
          approval.customerId, approval.verificationMethod, approval.requireSoleMatch)
      }
      const { rows: [decided] } = await client.query<LinkRequest>(`
        UPDATE app_data.customer_link_requests SET status = $2, decided_at = now(), decided_by = $3,
          customer_id = $4, verification_method = $5 WHERE id = $1 RETURNING *
      `, [request.id, approval ? 'approved' : 'rejected', staffId, approval?.customerId ?? null, approval?.verificationMethod ?? null])
      return decided!
    })
  }

  async unlink(customerId: string, identityId: string, staffId: string) {
    return inTransaction(this.pool(), async (client) => {
      const { rows: [account] } = await client.query<LinkAccount>(`
        SELECT platform, account_key AS "accountKey", platform_user_id AS "userId"
        FROM ops.customer_identities WHERE id = $1 AND customer_id = $2 AND ${verifiedIdentity}
      `, [identityId, customerId])
      if (!account) throw ApiError.notFound()
      await this.lockAccount(client, account)
      const active = await this.findActive(client, account)
      if (active?.id !== identityId || active.status !== 'verified' || active.customer_id !== customerId) throw ApiError.notFound()
      const customer = await this.lockCustomer(client, customerId)
      await this.revoke(client, identityId, staffId)
      if (account.platform !== 'line' || account.accountKey !== LINE_ACCOUNT_KEY ||
        customer.Line?.trim().toLowerCase() !== account.userId.toLowerCase()) return
      const next = await this.firstVerifiedLine(client, customerId)
      await this.writeLineCopy(client, customerId, next ?? '', staffId)
    })
  }

  async saveLinkNotice(id: string, messageId: number, customerId: string | null) {
    const { rows: [request] } = await this.pool().query<LinkRequest>(`
      UPDATE app_data.customer_link_requests SET telegram_message_id = $2, telegram_customer_id = $3
      WHERE id = $1 RETURNING *
    `, [id, messageId, customerId])
    return request!
  }

  async telegramStaffId(telegramId: string) {
    const { rows: [row] } = await this.pool().query<{ staff_id: string }>(
      'SELECT staff_id FROM app_data.customer_link_telegram_staff WHERE telegram_user_id = $1', [telegramId],
    )
    return row?.staff_id
  }

  async registerTelegramStaff(telegramId: string, staffId: string, actor: string) {
    const { rowCount } = await this.pool().query(`
      INSERT INTO app_data.customer_link_telegram_staff (telegram_user_id, staff_id, registered_by)
      VALUES ($1, $2, $3) ON CONFLICT DO NOTHING
    `, [telegramId, staffId, actor])
    if (!rowCount && (await this.telegramStaffId(telegramId)) !== staffId) {
      throw ApiError.conflict('Telegram ID or StaffId is already registered')
    }
  }

  private async approveLink(client: PoolClient, account: LinkAccount, request: LinkRequest, staffId: string,
    customerId: string, method: LinkVerification, requireSoleMatch: boolean) {
    const identity = await this.findActive(client, account)
    if (!identity || identity.id !== request.identity_id || identity.status !== 'pending' ||
      (identity.customer_id !== null && identity.customer_id !== customerId)) {
      throw ApiError.conflict('Account is no longer available for this request')
    }
    const customer = await this.lockCustomer(client, customerId)
    if (customer.phone !== request.phone) throw ApiError.conflict('Customer phone no longer matches the request')
    if (requireSoleMatch) {
      const { rows } = await client.query(`
        SELECT 1 FROM app_data."Customers" WHERE "CustomerID" <> $1 AND ${liveCustomers} AND ${phoneDigits} = $2 LIMIT 1
      `, [customerId, request.phone])
      if (rows.length) throw ApiError.conflict('Choose a matching customer in the staff app')
    }

    let targetPerson = await this.findPersonForCustomer(client, customerId)
    const prospectCustomer = identity.person_id ? await this.personCustomer(client, identity.person_id) : null
    if (prospectCustomer === undefined) throw ApiError.conflict('Account person is inactive')
    const { rows: [profiles] } = await client.query<{ conflict: boolean }>(`
      SELECT EXISTS (SELECT 1 FROM ops.customer_notes WHERE source_identity_id = $1 AND customer_id IS NULL AND ${profileNote})
        AND EXISTS (SELECT 1 FROM ops.customer_notes WHERE customer_id = $2 AND ${profileNote}) AS conflict
    `, [identity.id, customerId])
    const priorLine = account.platform === 'line' && account.accountKey === LINE_ACCOUNT_KEY
      ? await this.firstVerifiedLine(client, customerId) : null
    const replace = identity.person_id !== null && ((targetPerson && targetPerson !== identity.person_id)
      || (prospectCustomer !== null && prospectCustomer !== customerId) || profiles?.conflict)
    if (replace) {
      targetPerson ??= await this.createPerson(client, customerId, staffId)
      await this.revoke(client, identity.id, staffId)
      await client.query(`
        INSERT INTO ops.customer_identities (platform, account_key, platform_user_id, person_id, customer_id,
          status, verified_at, verified_by, verification_method, verification_basis, created_by, updated_by)
        VALUES ($1, $2, $3, $4, $5, 'verified', now(), $6, $7, 'customer_link_request', $6, $6)
      `, [account.platform, account.accountKey, account.userId, targetPerson, customerId, staffId, method])
    } else {
      await this.verify(client, identity, customerId, staffId, method, 'customer_link_request')
    }
    if (account.platform === 'line' && account.accountKey === LINE_ACCOUNT_KEY && !priorLine) {
      await this.writeLineCopy(client, customerId, account.userId, staffId)
    }
  }

  private async lockCustomer(client: PoolClient, customerId: string) {
    const { rows: [customer] } = await client.query<{ Line: string | null; phone: string }>(`
      SELECT "Line", ${phoneDigits} AS phone FROM app_data."Customers"
      WHERE "CustomerID" = $1 AND ${liveCustomers} FOR UPDATE
    `, [customerId])
    if (!customer) throw ApiError.notFound('Customer not found')
    return customer
  }

  private async firstVerifiedLine(client: PoolClient, customerId: string) {
    const { rows: [row] } = await client.query<{ platform_user_id: string }>(`
      SELECT platform_user_id FROM ops.customer_identities WHERE customer_id = $1 AND account_key = $2
      AND platform = 'line' AND ${verifiedIdentity} ORDER BY verified_at, id LIMIT 1
    `, [customerId, LINE_ACCOUNT_KEY])
    return row?.platform_user_id
  }

  private async writeLineCopy(client: PoolClient, customerId: string, lineId: string, staffId: string) {
    await client.query(`
      UPDATE app_data."Customers" SET "Line" = $2, "UpdatedBy" = $3,
        "UpdatedAt" = statement_timestamp() AT TIME ZONE 'Asia/Bangkok' WHERE "CustomerID" = $1
    `, [customerId, lineId || null, staffId])
  }

  private async revoke(client: PoolClient, identityId: string, staffId: string) {
    await client.query(`
      UPDATE ops.customer_identities SET status = 'revoked', revoked_at = now(), revoked_by = $2, updated_by = $2
      WHERE id = $1 AND ${activeIdentity}
    `, [identityId, staffId])
  }

  private lockAccount(client: PoolClient, account: LinkAccount) {
    return lockTransaction(client, 'ops.person-identity:' + account.platform + ':' + account.accountKey + ':' + account.userId)
  }

  private async findActive(client: PoolClient, account: LinkAccount) {
    const { rows } = await client.query<Identity>(`
      SELECT id, platform_user_id, person_id, customer_id, status FROM ops.customer_identities
      WHERE platform = $1 AND account_key = $2 AND platform_user_id = $3 AND ${activeIdentity} FOR UPDATE
    `, [account.platform, account.accountKey, account.userId])
    return rows[0]
  }

  private async createPending(client: PoolClient, account: LinkAccount) {
    const personId = await this.createPerson(client, null, CUSTOMER_REGISTRATION_ACTOR)
    const { rows: [identity] } = await client.query<Identity>(`
      INSERT INTO ops.customer_identities (platform, account_key, platform_user_id, person_id, created_by, updated_by)
      VALUES ($1, $2, $3, $4, $5, $5) RETURNING id, platform_user_id, person_id, customer_id, status
    `, [account.platform, account.accountKey, account.userId, personId, CUSTOMER_REGISTRATION_ACTOR])
    return identity!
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
