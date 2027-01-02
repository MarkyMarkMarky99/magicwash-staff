import { magicLinkExchangeResultSchema, magicLinkIssueResultSchema } from '../../../../../contracts/customer-auth/customer-auth-api.schema.js'
import { exportPKCS8, generateKeyPair, jwtVerify } from 'jose'
import { createHash } from 'node:crypto'
import { customerAuthRoutes } from '../../../../../server/modules/customer-auth/customer-auth.module.js'
import { createCustomerBotRoutes, customerBotRoutes } from '../../../../../server/modules/customer-links/customer-links.module.js'
import { CustomerBotCards } from '../../../../../server/modules/customer-links/customer-bot-cards.service.js'
import { botAppointmentResultSchema, botCardContextSchema } from '../../../../../contracts/customer-links/customer-bot-cards.schema.js'
import { CustomerLinksService } from '../../../../../server/modules/customer-links/customer-links.service.js'
import { CustomerLinkTelegram } from '../../../../../server/modules/customer-links/customer-link-telegram.client.js'
import { CustomerLinkWebhook } from '../../../../../server/modules/customer-links/customer-link-webhook.js'
import { linkAcknowledgement } from '../../../../../contracts/customer-links/customer-links-api.schema.js'
import type { StaffMember } from '../../../../../server/shared/auth/staff-list.js'
import { runCustomerIdentityBackfill } from '../../../../../scripts/one-off/customer-identity-backfill.js'
import { createCustomersTransactionRepository } from '../../../../../server/sheets/Customers/Customers.repository.js'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Pool } from 'pg'
import { CustomerIdentityRepository, customerIdentities } from '../../../../../server/shared/repositories/customer-identity.repository.js'
import { CustomerAppRegistration } from '../../../../../server/modules/customer-app/customer-registration.js'
import { CustomerRegistrationService } from '../../../../../server/modules/customers/customer-registration.service.js'
import { CustomerBooking } from '../../../../../server/modules/customer-app/customer-booking.js'
import { CustomerReadService } from '../../../../../server/modules/customer-app/customer-read.service.js'
import { createCustomerReadSources } from '../../../../../server/modules/customer-app/customer-read.source.js'
import type { SourceRow } from '../../../../../server/modules/customer-app/customer-read.mapper.js'
import { CustomerNotices } from '../../../../../server/modules/customer-app/customer-notices.js'
import { customersTableContract } from '../../../../../server/sheets/Customers/Customers.table-contract.js'
import { appointmentsTableContract } from '../../../../../server/sheets/Appointments/Appointments.table-contract.js'
import { postgresFixture } from '../../shared/repositories/postgres-test-helper.js'
import { ReadQueryDTO } from '../../../../../server/shared/dtos/read-query.dto.js'

const { db } = await postgresFixture()
const folder = process.env.CUSTOMER_IDENTITY_MIGRATIONS_DIR ?? 'C:/MagicwashAI/db/migrations'
const files = readdirSync(folder)
const fields = Object.keys(customersTableContract.columns).map(column => '"' + column + '" text')
fields[fields.indexOf('"CustomerID" text')] += ' PRIMARY KEY'
await db.exec(`
  CREATE ROLE service_role;
  CREATE SCHEMA ops;
  CREATE SCHEMA sheets_current;
  CREATE TABLE sheets_current."Customers" (
    ` + fields.join(', ') + `,
    _source_row integer NOT NULL, _sheet_cells jsonb NOT NULL, _removed_at timestamptz
  );
  CREATE TABLE ops.chat_conversations (
    id uuid PRIMARY KEY, customer_id text, platform text, account_key text, verified_at timestamptz
  );
  CREATE TABLE ops.customer_notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id text NOT NULL, order_id text,
    content text, tags text[], is_pinned boolean, sensitivity text, deleted_at timestamptz,
    created_at timestamptz DEFAULT now(), updated_at timestamptz, updated_by text
  );
  CREATE TABLE ops.care_followups (
    id uuid PRIMARY KEY, title text, customer_id text, created_by text, task_type text, status text,
    owner_staff_id text, deleted_at timestamptz, sensitivity text, next_run_at timestamptz
  );
  CREATE FUNCTION ops.care_followup_canonical_lists(text[], smallint[], time[]) RETURNS boolean
    LANGUAGE sql AS $$ SELECT true $$;
`)
const migrations = ['20261214123000', '20270101130000', '20270101180000', '20270101190000', '20270101200000', '20270103003000']
for (const prefix of migrations) {
  const name = files.find(file => file.startsWith(prefix + '_'))
  assert.ok(name, 'missing migration ' + prefix)
  const sql = readFileSync(join(folder, name), 'utf8')
    .replaceAll('__CONTEXT_TOKEN_DIGEST__', '1'.repeat(64))
    .replaceAll('__CAPTURE_TOKEN_DIGEST__', '2'.repeat(64))
    .replaceAll('__TOKEN_DIGEST__', '3'.repeat(64))
  await db.exec(sql)
}
await db.exec(readFileSync('db/migrations/20270103010000_customer_link_requests.sql', 'utf8'))
await db.exec(readFileSync('db/migrations/20270103020000_customer_magic_links.sql', 'utf8'))
process.env.CUSTOMERS_STORE = 'supabase'
process.env.APPOINTMENTS_STORE = 'supabase'
process.env.CUSTOMER_TELEGRAM_BOT_TOKEN = 'synthetic'
process.env.CUSTOMER_TELEGRAM_CHAT_IDS = '0'
process.env.LINE_MESSAGING_ACCESS_TOKEN = 'synthetic'
const counts = { telegram: 0, line: 0 }
const noticeTexts: string[] = []
const notices = new CustomerNotices(async (input, options) => {
  if (String(input).includes('telegram')) {
    counts.telegram++
    noticeTexts.push(JSON.parse(String(options?.body)).text)
  } else counts.line++
  return new Response(null, { status: 502 })
})

type Query = { text: string; values?: unknown[] }
const queries: string[] = []
const query = async (input: string | Query, values?: unknown[]) => {
  const text = typeof input === 'string' ? input : input.text
  queries.push(text)
  const result = await db.query(text, typeof input === 'string' ? values : input.values)
  return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length, command: text.split(' ')[0] }
}
let available = Promise.resolve()
let checkedOut = false
const client = { query }
const pool = {
  query: async (input: string | Query, values?: unknown[]) => {
    await available
    return query(input, values)
  },
  connect: async () => {
    const previous = available
    let release!: () => void
    available = new Promise<void>((done) => { release = done })
    await previous
    assert.equal(checkedOut, false)
    checkedOut = true
    return { ...client, release: () => { checkedOut = false; release() } }
  },
} as unknown as Pool
const identities = new CustomerIdentityRepository(() => pool)
const customers = createCustomersTransactionRepository(pool)
const lineId = (digit: string) => 'U' + digit.repeat(32)
const now = () => new Date('2027-01-02T04:00:00Z')
await customers.batchAppend([
  { CustomerID: 'old', CustomerIndex: 'OLD', CustomerName: 'Legacy', Phone: '081-234-5678', Line: lineId('1'), UpdatedBy: 'liff' },
  { CustomerID: 'changed', CustomerIndex: 'CHG', Line: lineId('2'), UpdatedBy: 'liff', UpdatedAt: '2027-01-01 12:00:00' },
  { CustomerID: 'conflict', CustomerIndex: 'CNF', Line: lineId('3'), UpdatedBy: 'liff' },
  { CustomerID: 'carry', CustomerIndex: 'CAR', Line: lineId('4'), UpdatedBy: 'liff' },
])
await query("INSERT INTO ops.customer_identities (platform, account_key, platform_user_id, customer_id, created_by, updated_by) VALUES ('line', '@990pnufi', $1, 'carry', 'test', 'test')",[lineId('4')])
const unrelatedPending = await identities.signIn(lineId('3'))
const candidate = async (id: string) => (await identities.candidates()).find((row) => row.customerId === id)!
assert.equal((await identities.backfill(await candidate('old'), { write: false, cutover: false })).status, 'eligible')
assert.equal((await identities.backfill(await candidate('old'), { write: true, cutover: true })).status, 'review')
assert.equal((await identities.backfill(await candidate('old'), { write: true, cutover: false })).status, 'verified')
assert.equal((await identities.backfill(await candidate('old'), { write: true, cutover: false })).status, 'already_verified')
assert.equal((await identities.backfill(await candidate('changed'), { write: true, cutover: false })).status, 'review')
assert.equal((await identities.backfill(await candidate('conflict'), { write: true, cutover: false })).status, 'review')
assert.equal((await identities.backfill(await candidate('carry'), { write: true, cutover: false })).status, 'verified')
assert.equal((await identities.resolve(unrelatedPending.id))?.customerId, null)
assert.equal((await identities.signIn(lineId('1'))).customerId, 'old')
const methods = await db.query<{ verification_method: string }>("SELECT verification_method FROM ops.customer_identities WHERE status = 'verified'")
assert.deepEqual(methods.rows.map(row => row.verification_method), ['legacy_carried_over_unverified', 'legacy_carried_over_unverified'])

const pending = await identities.signIn(lineId('5'))
const active = await Promise.all([identities.signIn(lineId('5')), identities.signIn(lineId('5'))])
assert.deepEqual(active, [pending, pending])
const botId = lineId('6')
const prospect = await db.query<{ id: string }>("INSERT INTO ops.persons (created_by, updated_by) VALUES ('sakura','sakura') RETURNING id")
const personId = prospect.rows[0]!.id
const botRow = await db.query<{ id: string; binding_version: string }>(
  "INSERT INTO ops.customer_identities (platform, account_key, platform_user_id, person_id, created_by, updated_by) VALUES ('line', '@990pnufi', $1, $2, 'sakura', 'sakura') RETURNING id, binding_version",
  [botId, personId],
)
const bot = await identities.signIn(botId)
assert.equal(bot.id, botRow.rows[0]!.id)
await query("INSERT INTO ops.customer_notes (person_id, source_identity_id, source_binding_version, content, tags, is_pinned, sensitivity) VALUES ($1,$2,$3,'synthetic',ARRAY['general','profile'],true,'general')",
  [personId, bot.id, botRow.rows[0]!.binding_version])

const labels: { CustomerLabel: string; CustomerID: string | null }[] =
  ['AAA', 'AAB', 'AAC', 'AAD'].map(CustomerLabel => ({ CustomerLabel, CustomerID: null }))
let ids = 0
const noticeLog: unknown[][] = []
const consoleError = console.error
console.error = (...parts: unknown[]) => { noticeLog.push(parts) }
const registrar = new CustomerAppRegistration(new CustomerRegistrationService({
  customers: () => customers,
  mapping: () => ({
    read: async () => labels.map(row => ({ ...row })),
    update: async (label, patch) => {
      const row = labels.find(item => item.CustomerLabel === label)!
      Object.assign(row, patch)
      return row
    },
  }),
  generateId: () => 'customer-' + ++ids,
  now,
  random: () => 0,
}), identities, notices)
const contact = { customerName: 'Synthetic Customer', address: 'Synthetic Address', email: 'synthetic@example.test' }
await assert.rejects(registrar.register(pending, { ...contact, phone: '0812345678' }), { status: 409 })
assert.equal(labels.filter(row => row.CustomerID).length, 0)
assert.equal((await customers.read()).length, 4)

const results = await Promise.allSettled([
  registrar.register(bot, { ...contact, phone: '0811111111' }),
  registrar.register(bot, { ...contact, phone: '0822222222' }),
])
assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
const savedRegistration = results.find(result => result.status === 'fulfilled')
assert.ok(savedRegistration)
assert.equal(savedRegistration.value.customerType, null)
const registered = (await identities.resolve(bot.id))!
assert.ok(registered.customerId)
assert.equal((await customers.read()).length, 5)
assert.deepEqual(labels.filter(row => row.CustomerID).map(row => row.CustomerID), [registered.customerId])
assert.equal((await customers.readByKeys([registered.customerId]))[0]!.Line, botId)
assert.equal((await db.query<{ customer_id: string }>('SELECT customer_id FROM ops.persons WHERE id = $1', [personId])).rows[0]!.customer_id, registered.customerId)
assert.equal((await db.query<{ customer_id: string }>('SELECT customer_id FROM ops.customer_notes WHERE person_id = $1', [personId])).rows[0]!.customer_id, registered.customerId)
assert.deepEqual(counts, { telegram: 1, line: 1 })
assert.deepEqual(noticeLog.filter(args => args[0] === 'Customer notice failed')
  .map(args => args[1]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  [{ notice: 'registration-line' }, { notice: 'registration-telegram' }])
assert.deepEqual(noticeLog.filter(args => args[0] === 'Customer notice rejected')
  .map(args => args[1]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  [{ provider: 'LINE', status: 502 }, { provider: 'Telegram', status: 502 }])

const phoneA = await identities.signIn(lineId('7'))
const phoneB = await identities.signIn(lineId('8'))
const duplicatePhone = { ...contact, phone: '0833333333' }
const phoneAttempts = await Promise.allSettled([registrar.register(phoneA, duplicatePhone), registrar.register(phoneB, duplicatePhone)])
assert.equal(phoneAttempts.filter(result => result.status === 'fulfilled').length, 1)
assert.equal((await customers.read()).filter(row => row.Phone === duplicatePhone.phone).length, 1)
const phoneFailure = phoneAttempts.find(result => result.status === 'rejected')
assert.equal(phoneFailure?.reason.status, 409)
assert.deepEqual(phoneFailure?.reason.details, { code: 'duplicate_phone', canRequestLink: true })

const rollbackIdentity = await identities.signIn(lineId('9'))
await query(`ALTER TABLE ops.customer_identities ADD CONSTRAINT test_refuse_registration
  CHECK (platform_user_id <> 'U99999999999999999999999999999999' OR status <> 'verified')`)
await assert.rejects(registrar.register(rollbackIdentity, { ...contact, phone: '0844444444' }))
assert.equal((await customers.read()).some(row => row.Phone === '0844444444'), false)
assert.equal((await identities.resolve(rollbackIdentity.id))?.canRegister, true)
assert.equal((await db.query<{ customer_id: string | null }>(
  'SELECT p.customer_id FROM ops.persons p JOIN ops.customer_identities i ON p.id=i.person_id WHERE i.id=$1',
  [rollbackIdentity.id],
)).rows[0]!.customer_id, null)
assert.equal(labels.filter(row => row.CustomerID).length, 2)

let orderRows: SourceRow[] = []
let orderReadsFail = false
const sources = createCustomerReadSources(async name => {
  assert.equal(name, 'orders')
  if (orderReadsFail) throw new Error('Synthetic orders read failure')
  return orderRows
})
const readService = new CustomerReadService(sources)
const hasOpenOrder = (id: string) => readService.hasOpenOrder(id)
const booking = new CustomerBooking(() => pool, identities, notices, now, async (id) => ({
  customerId: id === 'foreign-order' ? 'old' : registered.customerId!,
  status: id === 'completed' ? 'COMPLETED' : id === 'cancelled' ? 'CANCELLED' : 'SUBMITTED',
}), hasOpenOrder)
await assert.rejects(booking.create(registered, {
  appointmentType: 'DELIVERY', appointmentDate: '2027-01-02', timeSlot: '13:00-15:00', orderId: 'foreign-order',
}), { status: 404 })
const pickup = { appointmentType: 'PICKUP', appointmentDate: '2027-01-02', timeSlot: '13:00-15:00' }
for (const invalid of [
  { timeSlot: '10:00-12:00' }, { timeSlot: 'invalid' }, { appointmentDate: '2027-01-05' },
  { appointmentDate: '2027-01-17' }, { appointmentDate: '2027-01-01' }, { appointmentDate: '2027-02-30' },
  { appointmentType: 'DELIVERY' }, { appointmentType: 'DELIVERY', orderId: 'a,b' },
  { appointmentType: 'PICKUP', orderId: 'own' }, { customerId: 'old' }, { address: 'override' },
]) await assert.rejects(booking.create(registered, { ...pickup, ...invalid }), { status: invalid.timeSlot === '10:00-12:00'
  || ['2027-01-05', '2027-01-17', '2027-01-01'].includes(invalid.appointmentDate ?? '') ? 400 : 422 })
const bookings = await Promise.allSettled([booking.create(registered, pickup), booking.create(registered, pickup)])
assert.equal(bookings.filter(result => result.status === 'fulfilled').length, 1)
assert.equal((await booking.list(registered.customerId)).length, 1)
assert.equal((await booking.list('old')).length, 0)
assert.equal(counts.telegram, 3)
const snapshot = await db.query<{ Address: string; Status: string }>('SELECT "Address","Status" FROM app_data."Appointments"')
assert.equal(JSON.parse(snapshot.rows[0]!.Address).Address, contact.address)
assert.equal(snapshot.rows[0]!.Status, 'PENDING', 'Customer booking is pending in storage')

const delivery = { ...pickup, appointmentType: 'DELIVERY', orderId: 'own' }
const tomorrowDelivery = { ...delivery, appointmentDate: '2027-01-03' }
await assert.rejects(booking.create(registered, delivery), { status: 400 })
await assert.rejects(booking.create(registered, { ...pickup, timeSlot: '18:00-20:00' }), { status: 409 })
assert.deepEqual(await sources.orders().read(), [])
orderRows = ['own', 'own-2'].map(id => ({ id, customer_id: registered.customerId, status: 'SUBMITTED' }))
const firstDelivery = await booking.create(registered, tomorrowDelivery)
const secondDelivery = await booking.create(registered, { ...tomorrowDelivery, orderId: 'own-2' })
assert.deepEqual([firstDelivery.deliveryOrderId, secondDelivery.deliveryOrderId], ['own', 'own-2'])
assert.equal((await booking.list(registered.customerId)).filter(row => row.status === 'PENDING').length, 3)
const updateDeliveryStatus = (status: string) => query(
  'UPDATE app_data."Appointments" SET "Status" = $1 WHERE "AppointmentID" = $2', [status, firstDelivery.appointmentId],
)
await query('UPDATE app_data."Appointments" SET "AppointmentDate" = $2 WHERE "AppointmentID" = $1',
  [firstDelivery.appointmentId, pickup.appointmentDate])
for (const status of ['PENDING', 'CONFIRMED', 'IN_TRANSIT']) {
  await updateDeliveryStatus(status)
  await assert.rejects(booking.create(registered, { ...tomorrowDelivery, timeSlot: '18:00-20:00' }), { status: 409 })
}
for (const orderId of ['completed', 'cancelled']) {
  await assert.rejects(booking.create(registered, { ...tomorrowDelivery, orderId }), { status: 409 })
}
await assert.rejects(booking.create(registered, { ...pickup, appointmentDate: '2027-01-03' }),
  { status: 409, details: { code: 'open_order' } })
assert.deepEqual(await sources.orders().read(), [], 'The pickup check did not consume the cached order list')
await query('UPDATE app_data."Appointments" SET "Status" = $1 WHERE "AppointmentDate" = $2', ['COMPLETED', '2027-01-02'])
let previousDelivery = firstDelivery
for (const status of ['COMPLETED', 'CANCELLED', 'NO_SHOW']) {
  await query('UPDATE app_data."Appointments" SET "Status" = $1 WHERE "AppointmentID" = $2', [status, previousDelivery.appointmentId])
  previousDelivery = await booking.create(registered, { ...tomorrowDelivery, appointmentDate: '2027-01-16' })
}
await assert.rejects(booking.create(registered, tomorrowDelivery), { status: 409 })
await query('UPDATE app_data."Appointments" SET "DeletedAt" = now() WHERE "AppointmentID" = $1', [previousDelivery.appointmentId])
await booking.create(registered, tomorrowDelivery)
orderRows = [
  { id: ' ', customer_id: registered.customerId, status: 'SUBMITTED' },
  { id: 'foreign', customer_id: 'old', status: 'SUBMITTED' },
  { id: 'done', customer_id: registered.customerId, status: ' completed ' },
  { id: 'cancelled', customer_id: registered.customerId, status: 'CANCELLED' },
]
assert.equal((await booking.create(registered, { ...pickup, appointmentDate: '2027-01-03' })).status, 'PENDING')

await query("UPDATE ops.customer_identities SET status='revoked', revoked_at=now(), revoked_by='test' WHERE id=$1",[bot.id])
assert.equal(await identities.resolve(bot.id), null)
assert.notEqual((await identities.signIn(botId)).id, bot.id)
assert.equal(await identities.resolve(bot.id), null)
assert.ok(queries.some(sql => sql.includes('pg_advisory_xact_lock')))
assert.ok(queries.some(sql => sql.includes(appointmentsTableContract.table) && sql.startsWith('INSERT')))
assert.equal((await customers.read(new ReadQueryDTO({ where: { CustomerID: 'old' } }))).length, 1)
await customers.batchAppend([
  { CustomerID: 'shared-one', Line: lineId('a'), UpdatedBy: 'liff' },
  { CustomerID: 'shared-two', Line: lineId('a'), UpdatedBy: 'liff' },
  { CustomerID: 'legacy-revoked', Line: lineId('e'), UpdatedBy: 'liff' },
  { CustomerID: 'another-binding', Line: lineId('b'), UpdatedBy: 'liff' },
  { CustomerID: 'another-person-binding', Line: lineId('c'), UpdatedBy: 'liff' },
  { CustomerID: 'untouched', Line: lineId('d'), UpdatedBy: 'liff' },
  { CustomerID: 'with-other-person', Line: lineId('f'), UpdatedBy: 'liff' },
])
await query("INSERT INTO ops.customer_identities (platform, account_key, platform_user_id, customer_id, created_by, updated_by) VALUES ('line', '@990pnufi', $1, 'old', 'test', 'test')", [lineId('b')])
await query(`
  INSERT INTO ops.customer_identities (platform, account_key, platform_user_id, person_id, created_by, updated_by)
  SELECT 'line', '@990pnufi', $1, id, 'test', 'test' FROM ops.persons WHERE customer_id = 'old'
`, [lineId('c')])

const revokedLegacy = await identities.signIn(lineId('e'))
await query("UPDATE ops.customer_identities SET status='revoked', revoked_at=now(), revoked_by='test' WHERE id=$1", [revokedLegacy.id])
const pendingAfterRevocation = await identities.signIn(lineId('e'))
await identities.signIn(lineId('f'))
await query("INSERT INTO ops.persons (customer_id, created_by, updated_by) VALUES ('with-other-person', 'test', 'test')")

async function runBackfill(...args: string[]) {
  const output: string[] = []
  await runCustomerIdentityBackfill(args, identities, line => output.push(line))
  return output.map(line => JSON.parse(line) as { customerId: string; status: string; reason?: string })
}

const review = await runBackfill()
assert.deepEqual(review.filter(result => result.status === 'review'), [
  { customerId: 'another-binding', status: 'review', reason: 'identity_names_another_customer' },
  { customerId: 'another-person-binding', status: 'review', reason: 'identity_names_another_customer' },
  { customerId: 'changed', status: 'review', reason: 'updated_or_unknown_origin' },
  { customerId: 'conflict', status: 'review', reason: 'unassigned_pending_identity' },
  { customerId: registered.customerId, status: 'review', reason: 'revoked_or_deleted_history' },
  { customerId: 'legacy-revoked', status: 'review', reason: 'revoked_or_deleted_history' },
  { customerId: 'shared-one', status: 'review', reason: 'shared_line_id' },
  { customerId: 'shared-two', status: 'review', reason: 'shared_line_id' },
  { customerId: 'with-other-person', status: 'review', reason: 'unassigned_pending_identity' },
])
assert.deepEqual((await runBackfill('--cutover')).find(row => row.customerId === 'untouched'),
  { customerId: 'untouched', status: 'review', reason: 'cutover_requires_confirmation' })
const staff = '--confirmed-by=staff-test'
await assert.rejects(runBackfill('--confirm=changed'), /requires a staff ID/)
await assert.rejects(runBackfill('--confirm=changed', '--confirmed-by='), /requires a staff ID/)
await assert.rejects(runBackfill(staff, '--write'), /requires --confirm/)
await assert.rejects(runBackfill('--confirm=changed,', staff), /distinct customer IDs/)
await assert.rejects(runBackfill('--confirm=changed,changed', staff), /distinct customer IDs/)
await assert.rejects(runBackfill('--confirm=changed,unknown', staff, '--write'), /missing from the legacy candidate list/)

assert.deepEqual(await runBackfill('--confirm=changed,conflict', staff, '--cutover'), [
  { customerId: 'changed', status: 'eligible' },
  { customerId: 'conflict', status: 'eligible' },
])
assert.equal((await identities.resolve(unrelatedPending.id))?.customerId, null)
assert.equal((await db.query("SELECT id FROM ops.customer_identities WHERE customer_id IN ('changed', 'untouched')")).rows.length, 0)

assert.deepEqual(await runBackfill('--confirm=shared-one,legacy-revoked,another-binding,another-person-binding', staff, '--write'),
  review.filter(row => ['shared-one', 'legacy-revoked', 'another-binding', 'another-person-binding'].includes(row.customerId)))
assert.equal((await identities.resolve(pendingAfterRevocation.id))?.customerId, null)
assert.deepEqual(await runBackfill('--confirm=with-other-person', staff, '--write'), [
  { customerId: 'with-other-person', status: 'review', reason: 'customer_already_has_another_person' },
])
assert.deepEqual(await runBackfill('--confirm=changed', staff, '--write'), [
  { customerId: 'changed', status: 'verified' },
])
assert.deepEqual(await runBackfill('--confirm=conflict', staff, '--cutover', '--write'), [
  { customerId: 'conflict', status: 'verified' },
])
assert.equal((await identities.resolve(unrelatedPending.id))?.customerId, 'conflict')
assert.deepEqual((await db.query(`
  SELECT customer_id, verification_method, verification_basis, verified_by
  FROM ops.customer_identities WHERE customer_id IN ('changed', 'conflict') ORDER BY customer_id
`)).rows, ['changed', 'conflict'].map(customer_id => ({
  customer_id, verification_method: 'legacy_confirmed_by_staff', verification_basis: 'staff_confirmed_legacy_review',
  verified_by: 'staff-test',
})))
assert.deepEqual(await runBackfill('--confirm=changed,conflict', '--confirmed-by=staff-other', '--write', '--cutover'), [
  { customerId: 'changed', status: 'already_verified' },
  { customerId: 'conflict', status: 'already_verified' },
])
assert.equal((await db.query("SELECT id FROM ops.customer_identities WHERE customer_id IN ('untouched','shared-one','shared-two','legacy-revoked','another-binding','another-person-binding')")).rows.length, 0)
const existingLine = 'U' + 'ab'.repeat(16)
const staleLine = 'U' + 'cd'.repeat(16)
const deletedLine = 'U' + 'ef'.repeat(16)
const removedLine = 'U' + '01'.repeat(16)
const stale = await identities.signIn(staleLine)
assert.equal(stale.canRegister, true)
await customers.batchAppend([
  { CustomerID: 'legacy-live-line', CustomerIndex: 'LEX', Line: existingLine },
  { CustomerID: 'added-after-sign-in', CustomerIndex: 'STL', Line: ' ' + staleLine.toUpperCase() + ' ' },
  { CustomerID: 'legacy-deleted-line', CustomerIndex: 'DEL', Line: deletedLine, DeletedAt: '2027-01-01 10:00:00' },
  { CustomerID: 'legacy-removed-line', CustomerIndex: 'REM', Line: removedLine },
])
await query('UPDATE app_data."Customers" SET _removed_at = now() WHERE "CustomerID" = $1', ['legacy-removed-line'])

const blocked = await identities.signIn(existingLine)
assert.equal(blocked.customerId, null)
assert.equal(blocked.canRegister, false)
assert.deepEqual(await identities.resolve(blocked.id), blocked)
assert.deepEqual(await identities.signIn(staleLine), { ...stale, canRegister: false })
assert.deepEqual(await identities.resolve(stale.id), { ...stale, canRegister: false })
assert.equal((await identities.signIn(deletedLine)).canRegister, true)
assert.equal((await identities.signIn(removedLine)).canRegister, true)

const beforeBlockedRegistration = (await customers.read()).length
const labelsBeforeBlockedRegistration = structuredClone(labels)
const noticesBeforeBlockedRegistration = { ...counts }
await assert.rejects(registrar.register(stale, { ...contact, phone: '0876543210' }),
  { status: 403, message: 'Contact the shop to register' })
assert.equal((await customers.read()).length, beforeBlockedRegistration)
assert.deepEqual(labels, labelsBeforeBlockedRegistration)
assert.deepEqual(counts, noticesBeforeBlockedRegistration)
assert.equal((await identities.resolve(stale.id))?.customerId, null)

process.env.CUSTOMER_BOT_SECRET_LINE = 'synthetic-line-worker'
process.env.CUSTOMER_BOT_SECRET_MESSENGER = 'synthetic-messenger-worker'
process.env.CUSTOMER_APPROVAL_TELEGRAM_BOT_TOKEN = 'synthetic-approval-bot'
process.env.CUSTOMER_APPROVAL_TELEGRAM_CHAT_ID = '-111'
process.env.CUSTOMER_APPROVAL_STAFF_URL = 'https://staff.example.test/office'
process.env.TELEGRAM_WEBHOOK_SECRET = 'synthetic-webhook'
const wire: Array<{ method: string; body: Record<string, unknown> }> = []
let failNotice = false
let messageId = 700
const telegram = new CustomerLinkTelegram(async (url, options) => {
  const method = String(url).split('/').at(-1)!
  const body = JSON.parse(String(options?.body))
  wire.push({ method, body })
  if (method === 'sendMessage' && failNotice) return new Response(null, { status: 502 })
  return Response.json({ ok: true, result: method === 'sendMessage' ? { message_id: ++messageId } : true })
})
const staffMember = (staffId: string, role: StaffMember['role']): StaffMember =>
  ({ staffId, role, name: staffId, email: '', departments: [] })
const approver = staffMember('approver', 'customer_service')
const admin = staffMember('admin', 'admin')
const staffById = async (id: string) => [approver, admin].find(member => member.staffId === id)
const links = new CustomerLinksService(identities, telegram, async () => [
  { customer_id: 'link-target', received_date: '2026-12-30' },
  { customer_id: 'link-target', received_date: new Date('2026-12-30T17:00:00Z') },
], staffById)
const webhook = new CustomerLinkWebhook(identities, telegram, links, staffById)

await customers.batchAppend([
  { CustomerID: 'link-target', CustomerIndex: 'LNK', CustomerName: 'Synthetic', Phone: '089 123 4567' },
  { CustomerID: 'link-other', CustomerIndex: 'OTH', CustomerName: 'Synthetic Two', Phone: '0891234567' },
  { CustomerID: 'link-single', CustomerIndex: 'ONE', CustomerName: 'Synthetic Three', Phone: '0851234567', Address: 'Synthetic Address' },
])
const first = await identities.signIn('U' + '71'.repeat(16))
const offered = { phone: '089-123-4567', name: 'Synthetic Chat' }
assert.deepEqual(await Promise.all([links.fromApp(first, offered), links.fromApp(first, offered)]),
  [linkAcknowledgement, linkAcknowledgement])
const [open] = await links.list()
assert.equal((await links.list()).length, 1)
assert.deepEqual(open!.matches.map(match => [match.customerCode, match.lastOrderDate]), [
  ['LNK', '2026-12-31'], ['OTH', null],
])
assert.equal((wire[0]!.body.text as string).includes('089'), false)
assert.equal((wire[0]!.body.text as string).includes('4567'), true)
assert.match(String(wire[0]!.body.text), /คำขอเชื่อมบัญชีลูกค้า/)
assert.equal(JSON.stringify(wire[0]!.body.reply_markup).includes('โทรยืนยันแล้ว อนุมัติ'), false)
assert.match(JSON.stringify(wire[0]!.body.reply_markup),
  new RegExp('https://staff[.]example[.]test/office/#/customer-link-requests[?]request=' + open!.id))
await assert.rejects(links.decide(open!.id, approver, 'approve', { customerId: 'link-single', verificationMethod: 'called_phone' }), { status: 409 })
await assert.rejects(links.decide(open!.id, approver, 'approve', { customerId: 'link-target' }), { status: 422 })
const competingDecisions = await Promise.allSettled([
  links.decide(open!.id, approver, 'approve', { customerId: 'link-target', verificationMethod: 'known_chat' }),
  links.decide(open!.id, admin, 'approve', { customerId: 'link-target', verificationMethod: 'called_phone' }),
])
assert.equal(competingDecisions.filter(result => result.status === 'fulfilled').length, 1)
assert.equal(competingDecisions.find(result => result.status === 'rejected')?.reason.status, 409)
assert.equal((await identities.resolve(first.id))?.customerId, 'link-target')
await assert.rejects(links.decide(open!.id, approver, 'reject'), { status: 409 })

const secondUser = 'U' + '72'.repeat(16)
const { rows: [secondPerson] } = await db.query<{ id: string }>(
  "INSERT INTO ops.persons (created_by, updated_by) VALUES ('sakura','sakura') RETURNING id",
)
await query(`INSERT INTO ops.customer_identities (platform, account_key, platform_user_id, person_id, created_by, updated_by)
  VALUES ('line', '@990pnufi', $1, $2, 'sakura', 'sakura')`, [secondUser, secondPerson!.id])
const second = await identities.signIn(secondUser)
const secondNote = (await db.query<{ person_id: string; binding_version: string }>(
  'SELECT person_id, binding_version FROM ops.customer_identities WHERE id = $1', [second.id],
)).rows[0]!
await query(`INSERT INTO ops.customer_notes (customer_id,content,tags,sensitivity)
  VALUES ('link-target','original',ARRAY['profile'],'general')`)
await query(`INSERT INTO ops.customer_notes (person_id,source_identity_id,source_binding_version,content,tags,sensitivity)
  VALUES ($1,$2,$3,'prospect',ARRAY['general','profile'],'general')`, [secondNote.person_id, second.id, secondNote.binding_version])
await links.fromApp(second, offered)
const [conflicting] = await links.list()
assert.equal(conflicting!.prospectHasProfile, true)
assert.equal(conflicting!.matches[0]!.hasProfile, true)
assert.deepEqual(conflicting!.matches[0]!.profileConflict, { customerProfile: 'original', prospectProfile: 'prospect' })
await links.decide(conflicting!.id, approver, 'approve', { customerId: 'link-target', verificationMethod: 'called_phone' })
assert.equal(await identities.resolve(second.id), null)
const replacement = await identities.signIn(second.lineUserId)
assert.notEqual(replacement.id, second.id)
assert.equal(replacement.customerId, 'link-target')
assert.deepEqual((await db.query("SELECT content, customer_id FROM ops.customer_notes WHERE content IN ('original', 'prospect') ORDER BY content")).rows, [
  { content: 'original', customer_id: 'link-target' }, { content: 'prospect', customer_id: null },
])
const lineCopy = async () => (await db.query<{ Line: string | null }>(
  'SELECT "Line" FROM app_data."Customers" WHERE "CustomerID" = $1', ['link-target'],
)).rows[0]?.Line
assert.equal(await lineCopy(), first.lineUserId)
await links.unlink('link-target', first.id, 'approver')
assert.equal(await identities.resolve(first.id), null)
assert.equal(await lineCopy(), replacement.lineUserId)
await links.unlink('link-target', replacement.id, 'approver')
assert.equal(await lineCopy(), null)
const newFirst = await identities.signIn(first.lineUserId)
assert.notEqual(newFirst.id, first.id)
assert.equal(newFirst.customerId, null)

delete process.env.CUSTOMER_APPROVAL_STAFF_URL
const messengerBody = { phone: '0851234567', userId: '1234567890', name: 'Synthetic Messenger' }
await assert.rejects(links.fromBot('wrong', messengerBody), { status: 401 })
await assert.rejects(links.fromBot(process.env.CUSTOMER_BOT_SECRET_LINE, messengerBody), { status: 422 })
await assert.rejects(links.fromBot(process.env.CUSTOMER_BOT_SECRET_MESSENGER, { ...messengerBody, platform: 'line' }), { status: 422 })
assert.deepEqual(await links.fromBot(process.env.CUSTOMER_BOT_SECRET_MESSENGER, messengerBody), linkAcknowledgement)
const [telegramRequest] = await links.list()
const notice = (await identities.linkRequest(telegramRequest!.id))
assert.ok(JSON.stringify(wire.at(-1)!.body.reply_markup)
  .includes('https://staff.magicwash-laundry.com/#/customer-link-requests?request=' + notice.id))
const compactId = notice.id.replaceAll('-', '')
const press = (data: string, telegramId = 765, chatId = -111, secret = process.env.TELEGRAM_WEBHOOK_SECRET) =>
  webhook.receive(secret, {
    callback_query: { id: 'callback', from: { id: telegramId }, data,
      message: { chat: { id: chatId }, message_id: Number(notice.telegram_message_id) } },
  })
await assert.rejects(press('cl:p:' + compactId, 765, -111, 'wrong'), { status: 401 })
await assert.rejects(press('cl:p:' + compactId, 765, -222), { status: 403 })
await press('cl:p:' + compactId)
assert.match(String(wire.at(-1)!.body.text), /765/)
await assert.rejects(links.registerTelegramStaff({ telegramUserId: '765', staffId: approver.staffId }, approver), { status: 403 })
await links.registerTelegramStaff({ telegramUserId: '765', staffId: approver.staffId }, admin)
await links.registerTelegramStaff({ telegramUserId: '766', staffId: admin.staffId }, admin)
await press('cl:P:' + compactId)
assert.equal((await identities.linkRequest(notice.id)).status, 'open')
await press('cl:p:' + compactId)
const markup = [...wire].reverse().find(entry => entry.method === 'editMessageReplyMarkup')?.body.reply_markup as
  { inline_keyboard: Array<Array<{ callback_data: string }>> }
const confirm = markup.inline_keyboard[0]![0]!.callback_data
assert.equal((await identities.linkRequest(notice.id)).status, 'open')
await press(confirm, 766)
assert.equal((await identities.linkRequest(notice.id)).status, 'open')
process.env.CUSTOMER_MESSENGER_PAGE_ACCESS_TOKEN = 'synthetic-page'
await customers.append({ CustomerID: 'late-match', CustomerIndex: 'LAT', Phone: '0851234567' })
await press(confirm)
assert.equal((await identities.linkRequest(notice.id)).status, 'open')
assert.match(String(wire.at(-1)!.body.text), /กรุณาตรวจสอบในแอปพนักงาน/)
await customers.update('late-match', { Phone: '0801234567' })
await press(confirm)
assert.equal((await identities.linkRequest(notice.id)).status, 'approved')
assert.equal((await links.accounts('link-single'))[0]?.accountKey, '109833955121098')
const closed = [...wire].reverse().find(entry => entry.method === 'editMessageText')!.body
assert.deepEqual(closed.reply_markup, { inline_keyboard: [] })
const decided = await identities.linkRequest(notice.id)
const bangkok = new Date(decided.decided_at!.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ')
assert.equal(closed.text, [
  'อนุมัติคำขอเชื่อมบัญชีแล้ว', 'ช่องทาง Messenger', 'รหัสลูกค้า ONE',
  'ดำเนินการโดย approver', 'เวลาไทย ' + bangkok,
].join('\n'))
await press('cl:r:' + compactId)
assert.match(String(wire.at(-1)!.body.text), /ดำเนินการแล้ว/)

failNotice = true
const unknown = await identities.signIn('U' + '73'.repeat(16))
for (let attempt = 0; attempt < 3; attempt++) {
  assert.deepEqual(await links.fromApp(unknown, { phone: '0999999999' }), linkAcknowledgement)
  const [created] = await links.list()
  assert.deepEqual(created!.matches, [])
  await links.decide(created!.id, approver, 'reject')
}
assert.deepEqual(await links.fromApp(unknown, { phone: '0891234567' }), linkAcknowledgement)
assert.deepEqual(await links.list(), [])
assert.ok(noticeLog.some(parts => JSON.stringify(parts) === JSON.stringify([
  'Customer link notification rejected', { provider: 'Telegram', status: 502 },
])))

process.env.CUSTOMER_APP_URL = 'https://customer.example.test/app'
customerIdentities.createMagicLink = identities.createMagicLink.bind(identities)
customerIdentities.exchangeMagicLink = identities.exchangeMagicLink.bind(identities)
const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true })
process.env.GOOGLE_SERVICE_ACCOUNT_KEY = Buffer.from(JSON.stringify({
  client_email: 'synthetic@example.test', private_key: await exportPKCS8(privateKey),
})).toString('base64')
const baseRequest = { method: 'POST', headers: {}, query: {}, params: {} }
const issue = (userId: string, secret = process.env.CUSTOMER_BOT_SECRET_MESSENGER, method = 'POST') =>
  customerBotRoutes.namedItems['magic-links'].handleRequest({
    ...baseRequest, method, body: { userId }, headers: { 'x-customer-bot-secret': secret },
  })
const exchange = (code: string, method = 'POST') =>
  customerAuthRoutes.namedItems['magic-link-exchange'].handleRequest({ ...baseRequest, method, body: { code } })
const issueCode = async (userId = messengerBody.userId, secret = process.env.CUSTOMER_BOT_SECRET_MESSENGER) => {
  const result = await issue(userId, secret)
  assert.equal(result.status, 200)
  assert.equal(result.headers?.['Cache-Control'], 'private, no-store')
  const parsed = magicLinkIssueResultSchema.parse((result.body as { data: unknown }).data)
  assert.equal(parsed.linkState, 'linked')
  const url = new URL(parsed.url!)
  assert.equal(url.origin + url.pathname, process.env.CUSTOMER_APP_URL)
  assert.equal(url.search, '')
  return new URLSearchParams(url.hash.slice(1)).get('magicCode')!
}
assert.equal((await issue(messengerBody.userId, 'wrong')).status, 401)
assert.equal((await issue(messengerBody.userId, undefined, 'GET')).status, 405)
const unlinked = await issue('7654321')
assert.deepEqual((unlinked.body as { data: unknown }).data, { linkState: 'unlinked', url: null })
assert.equal((await db.query('SELECT code_hash FROM app_data.customer_magic_links')).rows.length, 0)

const code = await issueCode()
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const binding = (await links.accounts('link-single'))[0]!
const stored = (await db.query<{ code_hash: string; identity_id: string; binding_version: string; ttl: number }>(`
  SELECT code_hash, identity_id, binding_version, extract(epoch FROM expires_at - clock_timestamp())::float AS ttl
  FROM app_data.customer_magic_links
`)).rows[0]!
assert.equal(stored.code_hash, hash(code))
assert.equal(stored.identity_id, binding.id)
assert.ok(stored.ttl > 595 && stored.ttl <= 600)
assert.equal((await exchange(code, 'GET')).status, 405)
const responses = await Promise.all([exchange(code), exchange(code)])
assert.deepEqual(responses.map(result => result.status).sort(), [200, 401])
const valid = responses.find(result => result.status === 200)!
const refused = responses.find(result => result.status === 401)!
const errorOf = (response: { status: number; body: unknown }) => {
  assert.equal(response.status, 401)
  return (response.body as { error: unknown }).error
}
const token = magicLinkExchangeResultSchema.parse((valid.body as { data: unknown }).data)
const { payload } = await jwtVerify(token.customToken, publicKey, {
  issuer: 'synthetic@example.test',
  audience: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
})
assert.equal(payload.uid, 'customer:' + binding.id)
assert.deepEqual(payload.claims, {
  customerChannel: 'magic-link', customerBindingVersion: stored.binding_version, customerSignedInAt: payload.iat,
})
const magicIdentity = await identities.resolveMagicLink(binding.id, stored.binding_version)
assert.equal(magicIdentity?.customerId, 'link-single')
assert.equal((await booking.create(magicIdentity!, pickup)).customerId, 'link-single')
assert.deepEqual(errorOf(await exchange(code)), errorOf(refused))
assert.deepEqual(errorOf(await exchange('invalid')), errorOf(refused))
assert.deepEqual(errorOf(await exchange('x'.repeat(43))), errorOf(refused))
const expired = await issueCode()
await query("UPDATE app_data.customer_magic_links SET expires_at = clock_timestamp() - interval '1 second' WHERE code_hash = $1", [hash(expired)])
assert.deepEqual(errorOf(await exchange(expired)), errorOf(refused))

const oldVersionCode = await issueCode()
await query('UPDATE app_data.customer_magic_links SET binding_version = gen_random_uuid() WHERE code_hash = $1', [hash(oldVersionCode)])
assert.deepEqual(errorOf(await exchange(oldVersionCode)), errorOf(refused))

const retryAfterSigningFailure = await issueCode()
const settings = process.env.GOOGLE_SERVICE_ACCOUNT_KEY
delete process.env.GOOGLE_SERVICE_ACCOUNT_KEY
assert.equal((await exchange(retryAfterSigningFailure)).status, 500)
process.env.GOOGLE_SERVICE_ACCOUNT_KEY = settings
assert.equal((await exchange(retryAfterSigningFailure)).status, 200)

const staleCode = await issueCode()
await links.unlink('link-single', binding.id, approver.staffId)
assert.equal(await identities.resolveMagicLink(binding.id, stored.binding_version), null)
assert.deepEqual(errorOf(await exchange(staleCode)), errorOf(refused))
assert.deepEqual(((await issue(messengerBody.userId)).body as { data: unknown }).data,
  { linkState: 'unlinked', url: null })
await assert.rejects(booking.create(magicIdentity!, { ...pickup, appointmentDate: '2027-01-03' }), { status: 401 })
assert.equal((await exchange(await issueCode(lineId('1'), process.env.CUSTOMER_BOT_SECRET_LINE))).status, 200)
assert.deepEqual(((await issue(botId, process.env.CUSTOMER_BOT_SECRET_LINE)).body as { data: unknown }).data,
  { linkState: 'unlinked', url: null })

let cardNow = '2027-01-02T04:59:00Z'
const cardBooking = new CustomerBooking(() => pool, identities, notices, () => new Date(cardNow), async () => ({
  customerId: cardIdentity.customerId!, status: 'SUBMITTED',
}), hasOpenOrder)
const cardRoutes = createCustomerBotRoutes(new CustomerBotCards(identities, cardBooking, registrar, links, async (id) => {
  const [row] = await customers.readByKeys([id])
  return { customerName: row!.CustomerName ?? '', address: row!.Address ?? null, phone: row!.Phone }
}))
const cardCall = (route: keyof typeof cardRoutes.namedItems, body: object,
  headers: Record<string, string | undefined> = { 'x-customer-bot-secret': process.env.CUSTOMER_BOT_SECRET_LINE }) =>
  cardRoutes.namedItems[route].handleRequest({ method: 'POST', query: {}, params: {}, body, headers })
const dataOf = (result: Awaited<ReturnType<typeof cardCall>>) => {
  assert.equal(result.status, 200, JSON.stringify(result.body))
  return (result.body as { data: unknown }).data
}
const newUser = { userId: 'U' + 'ce'.repeat(16) }
const duplicateUser = { userId: 'U' + 'ba'.repeat(16) }
const heldUser = { userId: existingLine }
const registrationInput = { ...contact, phone: '0870020011', location: '13.7563,100.5018' }
const linesBeforeCards = counts.line
assert.equal((await cardCall('card-context', newUser, {})).status, 401)
assert.equal((await cardCall('card-context', newUser, { 'x-customer-bot-secret': process.env.CUSTOMER_BOT_SECRET_MESSENGER })).status, 401)
assert.equal((await cardCall('card-context', newUser, { 'x-customer-bot-secret': process.env.CUSTOMER_BOT_SECRET_LINE, authorization: 'Bearer mixed' })).status, 401)
assert.deepEqual(dataOf(await cardCall('card-context', newUser)), { linkState: 'unlinked' })
assert.equal((await identities.lineCardAccount(newUser.userId)).identity, null)
assert.deepEqual(dataOf(await cardCall('card-context', heldUser)), { linkState: 'waiting_for_approval' })
assert.equal((await cardCall('registration', { ...newUser, ...registrationInput, email: undefined })).status, 422)
assert.deepEqual(dataOf(await cardCall('registration', { ...heldUser, ...registrationInput })), linkAcknowledgement)
assert.deepEqual(dataOf(await cardCall('registration', { ...duplicateUser, ...registrationInput, phone: '0812345678' })), linkAcknowledgement)
const pendingCardLink = (await identities.openLinkRequests()).find(request => request.platform_user_id === duplicateUser.userId)
assert.ok(pendingCardLink)
assert.deepEqual(dataOf(await cardCall('registration', { ...duplicateUser, ...registrationInput })), linkAcknowledgement)
assert.deepEqual(dataOf(await cardCall('card-context', duplicateUser)), { linkState: 'waiting_for_approval' })
assert.equal((await cardCall('appointments', { ...duplicateUser, appointmentDate: '2027-01-03', timeSlot: '13:00-15:00' })).status, 403)
const waitingIdentity = await identities.signIn(duplicateUser.userId)
await assert.rejects(registrar.register({ ...waitingIdentity, canRegister: true }, registrationInput), { status: 403 })
await links.decide(pendingCardLink.id, approver, 'reject')
assert.deepEqual(dataOf(await cardCall('card-context', duplicateUser)), { linkState: 'unlinked' })
assert.equal((await identities.openLinkRequests()).some(request => request.platform_user_id === duplicateUser.userId), false)
assert.equal((await identities.signIn(duplicateUser.userId)).canRegister, true)
assert.equal((await customers.read()).some(row => row.Phone === registrationInput.phone), false)

assert.deepEqual(dataOf(await cardCall('registration', { ...newUser, ...registrationInput })), { linkState: 'linked' })
const cardIdentity = (await identities.lineCardAccount(newUser.userId)).identity!
assert.equal((await customers.readByKeys([cardIdentity.customerId!]))[0]!.Location, registrationInput.location)
const afterRegistration = { ...counts }
assert.deepEqual(dataOf(await cardCall('registration', { ...newUser, ...registrationInput })), { linkState: 'linked' })
assert.deepEqual(counts, afterRegistration)

const contextFor = async () => {
  const response = await cardCall('card-context', newUser)
  assert.equal(response.headers?.['Cache-Control'], 'private, no-store')
  const context = botCardContextSchema.parse(dataOf(response))
  assert.equal(context.linkState, 'linked')
  assert.deepEqual(context.profile, { customerName: contact.customerName, address: contact.address })
  return context
}
const slot = { appointmentDate: '2027-01-02', timeSlot: '13:00-15:00' }
const todayPickup = { ...newUser, ...slot, notes: 'Gate <A>' }
assert.equal((await cardCall('appointments', { ...todayPickup, appointmentType: 'DELIVERY' })).status, 422)
assert.equal((await cardCall('appointments', { ...todayPickup, orderId: 'own' })).status, 422)
const slotsToday = async () => (await contextFor()).pickupAvailability.find(day => day.appointmentDate === slot.appointmentDate)?.timeSlots
assert.ok((await slotsToday())?.includes('13:00-15:00'), '61 minutes')
cardNow = '2027-01-02T05:01:00Z'
assert.equal((await cardCall('appointments', todayPickup)).status, 400, '59 minutes')
assert.equal((await slotsToday())?.includes('13:00-15:00'), false)
cardNow = '2027-01-02T05:00:00.001Z'
assert.equal((await cardCall('appointments', todayPickup)).status, 400, 'Less than 60 minutes by one millisecond')
cardNow = '2027-01-02T05:00:00Z'
assert.ok((await slotsToday())?.includes('13:00-15:00'), '60 minutes')
const todaySaved = botAppointmentResultSchema.parse(dataOf(await cardCall('appointments', todayPickup)))
assert.equal(todaySaved.status, 'PENDING')
assert.match(noticeTexts.at(-1)!, /รอการยืนยัน[\s\S]*Gate &lt;A&gt;/)
assert.deepEqual((await contextFor()).pickupAvailability, [])
assert.deepEqual((await contextFor()).appointments, [])
const editCard = ({ appointmentId, appointmentDate, timeSlot, status }: typeof todaySaved) => ({
  appointmentId, expected: { appointmentDate, timeSlot, status },
})
const testMove = { ...editCard(todaySaved), destination: { ...slot, appointmentDate: '2027-01-03' } }
const afterPickup = { ...counts }
assert.equal((await cardCall('appointments', todayPickup)).status, 409)
assert.equal((await cardCall('move-appointment', { ...newUser, ...testMove })).status, 409)
assert.equal((await cardCall('cancel-appointment', { ...newUser, ...editCard(todaySaved) })).status, 409)
assert.deepEqual(counts, afterPickup)
const markStatus = (id: string, status: string) => query(
  'UPDATE app_data."Appointments" SET "Status" = $2, "UpdatedBy" = $3 WHERE "AppointmentID" = $1', [id, status, 'staff'],
)
for (const status of ['CONFIRMED', 'IN_TRANSIT']) {
  await markStatus(todaySaved.appointmentId, status)
  assert.equal((await cardCall('appointments', { ...todayPickup, appointmentDate: '2027-01-03' })).status, 409)
}
await markStatus(todaySaved.appointmentId, 'COMPLETED')
cardNow = '2027-01-02T04:59:00Z'
const early = botAppointmentResultSchema.parse(dataOf(await cardCall('appointments', todayPickup)))
await markStatus(early.appointmentId, 'NO_SHOW')

cardNow = '2027-01-02T16:59:59.999Z'
assert.equal((await contextFor()).pickupAvailability[0]!.appointmentDate, '2027-01-03')
assert.equal((await contextFor()).pickupAvailability.at(-1)!.appointmentDate, '2027-01-16')
const nextDelivery = { ...delivery, appointmentDate: '2027-01-03' }
for (const [clock, allowed] of [
  ['2027-01-02T06:01:00Z', false],
  ['2027-01-02T06:00:00Z', true],
  ['2027-01-02T05:59:00Z', true],
] as const) {
  cardNow = clock
  if (!allowed) {
    await assert.rejects(cardBooking.create(cardIdentity, nextDelivery), { status: 400 })
    continue
  }
  const requested = await cardBooking.create(cardIdentity, nextDelivery)
  assert.equal(requested.status, 'PENDING')
  await markStatus(requested.appointmentId, 'CONFIRMED')
  const deliveryCard = editCard({ ...requested, status: 'CONFIRMED' })
  assert.equal(botAppointmentResultSchema.parse(dataOf(await cardCall('cancel-appointment', { ...newUser, ...deliveryCard }))).status, 'CANCELLED')
}
for (const [clock, allowed] of [
  ['2027-01-02T06:01:00Z', false],
  ['2027-01-02T06:00:00Z', true],
  ['2027-01-02T05:59:00Z', true],
] as const) {
  cardNow = clock
  const requested = await cardBooking.create(cardIdentity, { ...nextDelivery, appointmentDate: '2027-01-04' })
  const move = {
    ...newUser, ...editCard(requested),
    destination: { appointmentDate: nextDelivery.appointmentDate, timeSlot: nextDelivery.timeSlot },
  }
  const day = (await contextFor()).appointments.find(row => row.appointmentId === requested.appointmentId)
    ?.moveAvailability.find(row => row.appointmentDate === nextDelivery.appointmentDate)
  assert.equal(day?.timeSlots.includes('13:00-15:00'), allowed)
  const result = await cardCall('move-appointment', move)
  assert.equal(result.status, allowed ? 200 : 400)
  const current = allowed ? botAppointmentResultSchema.parse(dataOf(result)) : requested
  assert.equal(botAppointmentResultSchema.parse(dataOf(await cardCall('cancel-appointment', { ...newUser, ...editCard(current) }))).status, 'CANCELLED')
}
cardNow = '2027-01-02T17:00:00Z'
await assert.rejects(cardBooking.create(cardIdentity, nextDelivery), { status: 400 })
assert.equal((await contextFor()).pickupAvailability.at(-1)!.appointmentDate, '2027-01-17')
assert.equal((await contextFor()).pickupAvailability.some(day => day.appointmentDate === '2027-01-05'), false)
assert.equal((await cardCall('appointments', { ...todayPickup, appointmentDate: '2027-01-05' })).status, 400)
assert.equal((await cardCall('appointments', { ...todayPickup, appointmentDate: '2027-01-18' })).status, 400)
const future = botAppointmentResultSchema.parse(dataOf(await cardCall('appointments', { ...todayPickup, appointmentDate: '2027-01-17' })))
assert.deepEqual((await contextFor()).appointments.map(row => row.appointmentId), [future.appointmentId])
orderRows = [{ id: 'returned-later', customer_id: cardIdentity.customerId, status: '' }]
assert.equal((await contextFor()).pickupBlockedByOpenOrder, true)
assert.deepEqual((await contextFor()).pickupAvailability, [])
const blockedPickup = await cardCall('appointments', { ...todayPickup, appointmentDate: '2027-01-04' })
assert.equal(blockedPickup.status, 409)
assert.deepEqual((blockedPickup.body as { error: { details: unknown } }).error.details, { code: 'open_order' })
await markStatus(future.appointmentId, 'CONFIRMED')
const destination = { ...slot, appointmentDate: '2027-01-04' }
const moveBody = { ...newUser, ...editCard({ ...future, status: 'CONFIRMED' }), destination }
assert.equal((await cardCall('move-appointment', { ...moveBody, expected: { ...moveBody.expected, status: 'PENDING' } })).status, 409)
assert.equal((await cardCall('move-appointment', { ...moveBody, expected: { ...moveBody.expected, appointmentDate: '2027-01-16' } })).status, 409)
assert.equal((await cardCall('move-appointment', { ...moveBody, expected: { ...moveBody.expected, timeSlot: '10:00-12:00' } })).status, 409)
assert.equal((await cardCall('cancel-appointment', { ...newUser, ...editCard(future) })).status, 409)
assert.equal((await cardCall('move-appointment', { ...moveBody, destination: { ...destination, appointmentDate: '2027-01-05' } })).status, 400)
assert.ok((await contextFor()).appointments[0]!.moveAvailability.some(day => day.appointmentDate === destination.appointmentDate))
await markStatus(future.appointmentId, 'IN_TRANSIT')
assert.deepEqual((await contextFor()).appointments, [])
assert.equal((await cardCall('move-appointment', moveBody)).status, 409)
await markStatus(future.appointmentId, 'CONFIRMED')
for (const user of [heldUser, duplicateUser, { userId: 'U' + 'cb'.repeat(16) }]) {
  assert.equal((await cardCall('appointments', { ...todayPickup, ...user })).status, 403)
  assert.equal((await cardCall('move-appointment', { ...moveBody, ...user })).status, 403)
  assert.equal((await cardCall('cancel-appointment', { ...editCard(future), ...user })).status, 403)
}
assert.equal((await cardCall('move-appointment', { ...moveBody, userId: lineId('1') })).status, 404)
assert.equal((await cardCall('cancel-appointment', { ...editCard(future), userId: lineId('1') })).status, 404)
await query('UPDATE app_data."Appointments" SET "RouteOrder" = 1 WHERE "AppointmentID" = $1', [future.appointmentId])
const beforeMove = counts.telegram
const moveResults = await Promise.all([cardCall('move-appointment', moveBody), cardCall('move-appointment', moveBody)])
assert.deepEqual(moveResults.map(result => result.status).sort(), [200, 409])
const moved = botAppointmentResultSchema.parse(dataOf(moveResults.find(result => result.status === 200)!))
assert.equal(moved.appointmentId, future.appointmentId)
assert.equal(moved.appointmentDate, destination.appointmentDate)
assert.equal(moved.status, 'PENDING')
assert.equal(counts.telegram, beforeMove + 1)
assert.match(noticeTexts.at(-1)!, /เลื่อนนัดหมาย.*รอการยืนยัน/)
const updated = await db.query<{ RouteOrder: number | null }>(
  'SELECT "RouteOrder" FROM app_data."Appointments" WHERE "AppointmentID" = $1', [moved.appointmentId],
)
assert.equal(updated.rows[0]!.RouteOrder, null)
const cancelBody = { ...newUser, ...editCard(moved) }
orderReadsFail = true
assert.equal(botAppointmentResultSchema.parse(dataOf(await cardCall('cancel-appointment', cancelBody))).status, 'CANCELLED')
assert.equal((await cardCall('cancel-appointment', cancelBody)).status, 409)
assert.equal(counts.telegram, beforeMove + 2)
assert.match(noticeTexts.at(-1)!, /ยกเลิกนัดหมาย/)
assert.equal((await cardBooking.list(cardIdentity.customerId!)).find(row => row.appointmentId === moved.appointmentId)?.status, 'CANCELLED')
const beforeFailedRead = counts.telegram
assert.equal((await cardCall('appointments', { ...todayPickup, appointmentDate: '2027-01-04' })).status, 500)
assert.equal((await cardCall('card-context', newUser)).status, 500)
assert.equal(counts.telegram, beforeFailedRead)
assert.equal((await cardBooking.list(cardIdentity.customerId!)).some(row => row.appointmentDate === destination.appointmentDate
  && row.status === 'PENDING'), false)
orderReadsFail = false
orderRows = []
assert.equal((await contextFor()).pickupBlockedByOpenOrder, false)
assert.ok((await contextFor()).pickupAvailability.length)
await identities.unlink(cardIdentity.customerId!, cardIdentity.id, approver.staffId)
await assert.rejects(cardBooking.move(cardIdentity, { ...editCard(moved), destination }), { status: 401 })
await assert.rejects(cardBooking.cancel(cardIdentity, editCard(moved)), { status: 401 })
assert.deepEqual(dataOf(await cardCall('card-context', newUser)), { linkState: 'waiting_for_approval' })
assert.deepEqual(dataOf(await cardCall('registration', { ...duplicateUser, ...registrationInput, phone: '0899990123' })), { linkState: 'linked' })
assert.equal(counts.line, linesBeforeCards)

await db.exec('SET ROLE authenticated')
await assert.rejects(db.query('SELECT * FROM app_data.customer_link_requests'), /permission denied/)
await assert.rejects(db.query('SELECT * FROM app_data.customer_magic_links'), /permission denied/)
await db.exec('RESET ROLE')

await db.close()
console.error = consoleError
console.log('Customer identity, registration, booking, Telegram and magic-link transactions passed')
