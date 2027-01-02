import assert from 'node:assert/strict'
import { CustomerSheetSync } from '../../../../../server/modules/customers/customer-sheet-sync.js'
import { getCustomerLabelLookup } from '../../../../../server/shared/customers/customer-label-lookup.js'
import type { SheetsApiValue } from '../../../../../server/shared/repositories/sheets-api.client.js'
import { customersRowSchema } from '../../../../../server/sheets/Customers/Customers.db-contract.js'
import { createCustomersSheetCopy, getCustomersRepository } from '../../../../../server/sheets/Customers/Customers.repository.js'
import { customersTableContract } from '../../../../../server/sheets/Customers/Customers.table-contract.js'
import { customersPostgresFixture } from './customers-postgres.fixture.js'

type Cell = SheetsApiValue
const headers = Object.keys(customersRowSchema.shape) as (keyof typeof customersRowSchema.shape)[]
const headersIndex = Object.fromEntries(headers.map((column, index) => [column, index]))
const sheetRow = (cells: Partial<Record<typeof headers[number], Cell>>) => headers.map((column) => cells[column] ?? null)
const serial = (date: string) => Date.parse(date.replace(' ', 'T') + 'Z') / 86_400_000 + 25_569

function sheetFixture(rows: Cell[][]) {
  const appended: Cell[][] = []
  const patches: Record<string, Cell>[] = []
  const dates: readonly string[] = ['date', 'timestamp']

  function enter(column: number, value: Cell): Cell {
    if (value === '' || value === null) return null
    assert.equal(typeof value, 'string')
    if (dates.includes(customersTableContract.columns[headers[column]!])) {
      assert.match(value as string, /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}:\d{2})?$/)
      return serial(value as string)
    }
    assert.match(value as string, /^'/)
    return (value as string).slice(1)
  }

  const fetchImpl: typeof fetch = async (input, options) => {
    const url = new URL(String(input))
    assert.equal(url.hostname, 'sheets.googleapis.com')
    assert.match(url.pathname, /\/synthetic-sheet\//)
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer test-token')
    const path = decodeURIComponent(url.pathname)
    if (path.endsWith('/values/Customers!A1:U')) {
      assert.equal(url.searchParams.get('valueRenderOption'), 'UNFORMATTED_VALUE')
      assert.equal(url.searchParams.get('dateTimeRenderOption'), 'SERIAL_NUMBER')
      return Response.json({ values: [headers, ...rows] })
    }
    if (path.endsWith('/values/Customers!1:1')) return Response.json({ values: [headers] })
    if (path.endsWith('/values/Customers!B:B')) {
      assert.equal(url.searchParams.get('valueRenderOption'), 'UNFORMATTED_VALUE')
      return Response.json({ values: [['CustomerID'], ...rows.map(row => [row[1]])] })
    }
    if (path.endsWith('/values:batchGet')) {
      const valueRanges = url.searchParams.getAll('ranges').map((range) => ({
        values: [rows[Number(/^Customers!A(\d+):U\d+$/.exec(range)![1]) - 2]],
      }))
      return Response.json({ valueRanges })
    }
    if (path.endsWith('/values:batchUpdate')) {
      const { valueInputOption, data } = JSON.parse(String(options?.body)) as {
        valueInputOption: string; data: { range: string; values: Cell[][] }[]
      }
      assert.equal(valueInputOption, 'USER_ENTERED')
      patches.push(Object.fromEntries(data.map(({ range, values }) => [range, values[0]![0]!])))
      for (const { range, values } of data) {
        const [, col, row] = /^Customers!([A-U])(\d+):[A-U]\d+$/.exec(range)!
        const index = col!.charCodeAt(0) - 65
        rows[Number(row) - 2]![index] = enter(index, values[0]![0]!)
      }
      return Response.json({ responses: data.map(() => ({})) })
    }
    if (path.endsWith('/values/Customers!A:A:append')) {
      assert.equal(url.searchParams.get('valueInputOption'), 'USER_ENTERED')
      const { values: [written] } = JSON.parse(String(options?.body)) as { values: Cell[][] }
      appended.push(written!)
      const persisted = written!.map((value, index) => enter(index, value))
      rows.push(persisted)
      const row = rows.length + 1
      return Response.json({
        updates: { updatedRows: 1, updatedRange: `Customers!A${row}:U${row}`, updatedData: { values: [persisted] } },
      })
    }
    return assert.fail(`Unexpected fake request: ${options?.method} ${url.pathname}`)
  }
  return {
    sheet: createCustomersSheetCopy({ sheetsApiClientOptions: { fetchImpl, accessTokenProvider: async () => 'test-token' } }),
    appended, patches,
  }
}

process.env.CUSTOMERS_SPREADSHEET_ID = 'synthetic-sheet'
process.env.CUSTOMERS_STORE = 'supabase'
const { db, repository } = await customersPostgresFixture()
const log = console.error
console.error = () => {}
try {
  getCustomersRepository().read = repository.read.bind(repository)
  const epoch = '2026-12-23'
  const blankId = sheetRow({ CustomerName: 'No ID', Phone: 'untouched' })
  const lostId = sheetRow({ CustomerID: 1234567, CustomerName: 'Lost a digit' })
  const invalidDate = sheetRow({ CustomerID: 'db12ab12', RegisteredDate: '2026-99-99' })
  const rows = [
    blankId,
    lostId,
    invalidDate,
    sheetRow({
      CustomerID: 12345678, CustomerIndex: 'DUP', CustomerName: '  LINE customer  ',
      Phone: 812345678, Line: 'duplicate', Location: 1e-8, ScheduledDays: '1 , 4',
      Timestamp: serial(epoch + ' 23:59:59'), UpdatedAt: serial(epoch + ' 11:07:08'),
      RegisteredDate: serial(epoch + ' 12:00:00'), LastVisitDate: serial(epoch + ' 00:00:00'),
      DeletedAt: serial(epoch + ' 12:00:00'),
    }),
    sheetRow({ CustomerID: 87654321, CustomerName: 'Stripped text', Phone: 812345678, Address: 'stale' }),
  ]
  const protectedRows = rows.slice(0, 3).map((row) => [...row])
  const { sheet, appended, patches } = sheetFixture(rows)
  await repository.batchAppend([
    {
      CustomerID: '87654321', CustomerIndex: 'DUP', CustomerName: 'Stripped text  ',
      Phone: '0812345678', Address: '=1+1', Facebook: '+10', Line: 'duplicate',
      Whatsapp: '-12', Email: '@example', ScheduledDays: '1 , 4',
      Timestamp: '2026-12-23 08:09:10', RegisteredDate: '2026-12-23',
      UpdatedAt: '2026-12-23 09:10:11', DeletedAt: '2026-12-24 10:11:12',
    },
    { CustomerID: '01234567', CustomerName: "'Literal apostrophe", Phone: '0812345678', LastVisitDate: '2026-12-25' },
    { CustomerID: '123e0004', CustomerName: 'Scientific notation', Phone: '0812345678' },
  ])

  const sync = new CustomerSheetSync({ store: () => 'supabase', table: () => repository, sheet: () => sheet })
  assert.equal((await getCustomerLabelLookup())('12345678').customerName, null)
  const result = await sync.run()
  assert.deepEqual(result, { imported: 1, updated: 1, appended: 2, failed: ['1234567', 'db12ab12'] })
  assert.equal((await getCustomerLabelLookup())('12345678').customerName, 'LINE customer')
  const [imported] = await repository.readByKeys(['12345678'])
  assert.deepEqual(
    Object.fromEntries(Object.entries(imported!).filter(([, value]) => value !== null)),
    {
      CustomerID: '12345678', CustomerIndex: 'DUP', CustomerName: '  LINE customer  ',
      Phone: '812345678', Line: 'duplicate', Location: '0.00000001', ScheduledDays: '1 , 4',
      Timestamp: 'Date(2026,11,23,23,59,59)', UpdatedAt: 'Date(2026,11,23,11,7,8)',
      RegisteredDate: 'Date(2026,11,23)', LastVisitDate: 'Date(2026,11,23)',
      DeletedAt: 'Date(2026,11,23,12,0,0)',
    },
  )
  const [patch] = patches
  assert.equal(patch!['Customers!E6:E6'], "'0812345678")
  assert.equal(patch!['Customers!F6:F6'], "'=1+1")
  assert.equal(patch!['Customers!I6:I6'], "'+10")
  assert.equal(patch!['Customers!K6:K6'], "'-12")
  assert.equal(patch!['Customers!L6:L6'], "'@example")
  assert.equal(patch!['Customers!H6:H6'], '2026-12-23')
  assert.equal(patch!['Customers!R6:R6'], '2026-12-23 09:10:11')
  assert.deepEqual(new Set(appended.map(row => row[headersIndex.CustomerID])), new Set(["'01234567", "'123e0004"]))
  assert.equal(appended.find(row => row[headersIndex.CustomerID] === "'01234567")?.[headersIndex.LastVisitDate], '2026-12-25')
  assert.deepEqual(rows.slice(0, 3), protectedRows)
  assert.deepEqual(await sync.run(), { imported: 0, updated: 0, appended: 0, failed: ['1234567', 'db12ab12'] })
  assert.equal(patches.length, 1)
  assert.equal(appended.length, 2)

  const overLimit = sheetFixture(Array.from({ length: 51 }, (_, index) => sheetRow({ CustomerID: `new-${index}` })))
  await assert.rejects(new CustomerSheetSync({
    store: () => 'supabase', table: () => repository, sheet: () => overLimit.sheet,
  }).run(), /Refusing to import 51 customers/)
  assert.equal(overLimit.patches.length, 0)
  assert.equal(overLimit.appended.length, 0)
} finally {
  console.error = log
  await db.close()
}

console.log('Customer sheet sync passed')
