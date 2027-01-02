import assert from 'node:assert/strict'
import type { VercelRequest } from '@vercel/node'
import { customerSheetSyncResponseSchema } from '../../../../../contracts/customers/customer-api.schema.js'
import { routeRegistry } from '../../../../../server/api/route-registry.js'
import { apiCatalog } from '../../../../../server/modules/api-contracts/api-catalog.js'
import { CustomerRegistrationService } from '../../../../../server/modules/customers/customer-registration.service.js'
import { customerService } from '../../../../../server/modules/customers/customer.module.js'
import { readPortalSource, reactCell } from '../../../../../server/modules/portal/portal-source-reader.js'
import type { StaffMember } from '../../../../../server/shared/auth/staff-list.js'
import { ApiError } from '../../../../../server/shared/http/api-error.js'
import { ApiGateway } from '../../../../../server/shared/http/api-gateway.js'
import { PostgresRepository } from '../../../../../server/shared/repositories/postgres/postgres.repository.js'
import type { SqlQuery } from '../../../../../server/shared/repositories/postgres/sql-builder.js'
import { SheetRepository } from '../../../../../server/shared/repositories/sheet.repository.js'
import { DuplicatePrimaryKeyError, WriteTransportError } from '../../../../../server/shared/repositories/write-errors.js'
import { createCustomersRepository, customersStore, getCustomersRepository } from '../../../../../server/sheets/Customers/Customers.repository.js'
import { customersTableContract } from '../../../../../server/sheets/Customers/Customers.table-contract.js'
import { customersPostgresFixture, type Customer } from './customers-postgres.fixture.js'

const request = { customerName: 'New Customer', phone: '0880000000', updatedBy: 'staff' }

function mapping(freeLabel = 'NEW') {
  const claims: string[] = []
  return {
    claims,
    read: async () => [{ CustomerLabel: 'ABC', CustomerID: null }, { CustomerLabel: freeLabel, CustomerID: null }],
    update: async (label: string, patch: { CustomerID?: string | null }) => {
      claims.push(`${label}:${patch.CustomerID}`)
      return { CustomerLabel: label, CustomerID: patch.CustomerID ?? null }
    },
  }
}

delete process.env.CUSTOMERS_STORE
process.env.CUSTOMERS_SPREADSHEET_ID = 'synthetic-sheet'
assert.equal(customersStore(), 'sheet')
assert.ok(createCustomersRepository(undefined) instanceof SheetRepository)
assert.ok(createCustomersRepository(' sheet ') instanceof SheetRepository)
assert.throws(() => createCustomersRepository('invalid'), /CUSTOMERS_STORE/)

{
  const sheet = createCustomersRepository(undefined)
  const labels = mapping()
  let reads = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input) => {
    assert.equal(new URL(String(input)).pathname, '/spreadsheets/d/synthetic-sheet/gviz/tq')
    reads++
    return new Response('google.visualization.Query.setResponse({"status":"ok","table":{"cols":[{"id":"C"},{"id":"E"}],"rows":[{"c":[{"v":" Abc "},{"v":"0812345678"}]}]}});')
  }
  let appended: Partial<Customer> | undefined
  sheet.append = async (row) => { appended = row; return row as Customer }
  try {
    const service = new CustomerRegistrationService({
      customers: () => sheet, mapping: () => labels, generateId: () => 'ab123456', random: () => 0,
    })
    const before = await readPortalSource('customers')
    assert.equal(before[0]!.Phone, '0812345678')
    const created = await service.create(request)
    assert.equal(created.customerIndex, 'NEW')
    assert.equal(appended?.CustomerIndex, 'NEW')
    assert.equal(reads, 2)
    assert.deepEqual(labels.claims, ['NEW:ab123456'])
  } finally {
    globalThis.fetch = originalFetch
  }
}

process.env.CUSTOMERS_STORE = ' supabase '
assert.equal(customersStore(), 'supabase')
const selected = getCustomersRepository()
assert.ok(selected instanceof PostgresRepository)
const { db, pool, queries, repository } = await customersPostgresFixture()
const originalFetch = globalThis.fetch
globalThis.fetch = async () => assert.fail('unexpected Sheets access in Supabase mode')
try {
  selected.read = repository.read.bind(repository)
  selected.update = repository.update.bind(repository)
  selected.append = repository.append.bind(repository)
  await repository.batchAppend([
    { CustomerID: 'a', CustomerIndex: ' Abc ', CustomerName: 'Thai Linen', Phone: '081-234-5678', Line: 'same', RegisteredDate: '2026-03-02' },
    { CustomerID: 'b', CustomerIndex: ' Abc ', CustomerName: 'Another Linen', Phone: '081-234-5678', Line: 'same', RegisteredDate: '2026-03-01' },
    { CustomerID: 'cc123456', CustomerIndex: 'ZZZ', CustomerName: 'Other', RegisteredDate: '2026-03-03' },
  ])
  assert.equal((await customerService.list({})).items.length, 3)
  const page = await customerService.list({ keyword: 'Linen', sortBy: 'registeredDate', sortOrder: 'desc', page: 2, perPage: 1 })
  assert.deepEqual(page.items.map((row) => row.customerId), ['b'])
  assert.deepEqual(page.pagination, { page: 2, perPage: 1 })
  assert.deepEqual((await customerService.list({ keyword: '081234', sortBy: 'registeredDate' })).items.map(row => row.customerId), ['b', 'a'])
  await assert.rejects(customerService.update('cc123456', { phone: '0812345678', updatedBy: 'staff' }), (error) =>
    error instanceof ApiError && error.status === 409 && error.message === 'duplicate_phone')
  assert.equal((await customerService.update('a', { customerName: 'Updated', address: null, updatedBy: 'staff' })).customerName, 'Updated')
  const [stored] = await repository.readByKeys(['a'])
  assert.equal(stored?.UpdatedAt, 'Date(2026,3,1,0,0,0)')
  assert.equal(stored?.Phone, '081-234-5678')
  const portal = await readPortalSource('customers')
  const portalCustomer = portal.find((row) => row.CustomerID === 'a')!
  assert.equal(portalCustomer.CustomerName, 'Updated')
  assert.equal(reactCell(portalCustomer.RegisteredDate, true), '2026-03-02')
  assert.equal(Object.hasOwn(portalCustomer, 'UpdatedAt'), false)

  const labels = mapping()
  const register = new CustomerRegistrationService({ mapping: () => labels, generateId: () => 'cd123456', random: () => 0 })
  const readsBefore = queries.length
  await assert.rejects(register.create({ ...request, phone: '0812345678' }), /duplicate_phone/)
  assert.deepEqual(labels.claims, [])
  assert.equal((await register.create(request)).customerIndex, 'NEW')
  assert.equal(queries.slice(readsBefore).filter(({ text }) => text.startsWith('SELECT')).length, 2)
  assert.deepEqual(labels.claims, ['NEW:cd123456'])
  const [registered] = await repository.readByKeys(['cd123456'])
  assert.equal(registered?.UpdatedAt, null)

  const rejected = mapping('FREE')
  await assert.rejects(new CustomerRegistrationService({
    mapping: () => rejected, generateId: () => 'a', random: () => 0,
  }).create({ ...request, phone: '0891234567' }), DuplicatePrimaryKeyError)
  assert.deepEqual(rejected.claims, ['FREE:a', 'FREE:'])

  const unknown = mapping('FREE')
  const uncertain = new PostgresRepository<Customer>({
    contract: customersTableContract,
    pool: () => ({
      query: pool.query,
      connect: async () => ({
        release: () => {},
        query: async (query: SqlQuery) => {
          await pool.query(query)
          throw Object.assign(new Error('connection interrupted'), { code: 'ECONNRESET' })
        },
      }),
    }) as unknown as typeof pool,
  })
  const uncertainRegistration = new CustomerRegistrationService({
    customers: () => uncertain, mapping: () => unknown, generateId: () => 'ef123456', random: () => 0,
  })
  await assert.rejects(uncertainRegistration.create({ ...request, phone: '0891234567' }), WriteTransportError)
  assert.deepEqual(unknown.claims, ['FREE:ef123456'])
  assert.equal((await repository.readByKeys(['ef123456'])).length, 1)

  const gateway = new ApiGateway(routeRegistry, async (req) => {
    if (!req.headers['x-test-role']) throw ApiError.unauthorized()
    return {
      role: req.headers['x-test-role'] as StaffMember['role'],
      staffId: 'test', email: 'test@example.test', name: 'Test Staff', departments: [],
    }
  })
  const call = (method: string, path: string, role?: StaffMember['role'], body?: object) => gateway.handleRequest({
    method, url: '/api' + path, headers: role ? { 'x-test-role': role } : {}, query: {}, body,
  } as VercelRequest)
  assert.equal((await call('GET', '/customers/sheet-sync', 'customer_service')).status, 405)
  assert.equal((await call('PATCH', '/customers/sheet-sync', 'admin', { customerName: 'Reserved route' })).status, 405)
  assert.equal((await call('GET', '/customers/cc123456', 'customer_service')).status, 200)
  assert.equal((await call('PATCH', '/customers/cc123456', 'admin', { customerName: 'Updated via item route' })).status, 200)
  assert.equal((await customerService.getById('cc123456')).customerName, 'Updated via item route')
  assert.equal((await call('POST', '/customers/a', 'admin')).status, 405)

  process.env.CUSTOMERS_STORE = 'sheet'
  for (const role of ['admin', 'customer_service', 'delivery'] as const) {
    assert.equal((await call('POST', '/customers/sheet-sync', role)).status, 409)
  }
  for (const role of ['billing', 'intake', 'staff'] as const) {
    assert.equal((await call('POST', '/customers/sheet-sync', role)).status, 403)
  }
  assert.equal((await call('POST', '/customers/sheet-sync')).status, 401)
  const path = '/customers/sheet-sync'
  const catalogRoute = apiCatalog.find((route) => route.method === 'POST' && route.path === path)
  assert.ok(catalogRoute?.response)
  assert.ok(customerSheetSyncResponseSchema.safeParse({ imported: 1, updated: 0, appended: 0, failed: ['123'] }).success)
  for (const [role, visible] of [['admin', true], ['delivery', true], ['customer_service', true], ['intake', false]] as const) {
    const result = await call('GET', '/contracts', role)
    assert.equal(result.status, 200)
    const { data } = result.body as { data: { routes: Array<{ method: string; path: string }> } }
    assert.equal(data.routes.some((route) => route.method === 'POST' && route.path === path), visible)
  }
} finally {
  globalThis.fetch = originalFetch
  await db.close()
}

console.log('Customer stores, registration, portal, permissions and catalog passed')
