import assert from 'node:assert/strict'
import { z } from 'zod'
import { SheetRepository } from '../../../../../server/shared/repositories/sheet.repository.js'
import { SheetsApiClient } from '../../../../../server/shared/repositories/sheets-api.client.js'
import { getInvoiceItemsRepository } from '../../../../../server/sheets/InvoiceItems/InvoiceItems.repository.js'
import { invoiceItemsRowSchema } from '../../../../../server/sheets/InvoiceItems/InvoiceItems.db-contract.js'

process.env.TEST_DELETE_SPREADSHEET_ID = 'delete-test'
const requests: unknown[] = []
let grid = [['Label', 'Id'], ['first', 'X'], [], ['untouched', 'Y'], ['last', ' X ']]
let failRead = false

const repository = new SheetRepository<{ Id: string; Label: string }>({
  contract: {
    row: z.object({ Id: z.string(), Label: z.string() }),
    primaryKey: 'Id',
    sheetName: 'Widgets',
    spreadsheetId: 'TEST_DELETE_SPREADSHEET_ID',
    writes: { append: false, update: false, delete: true },
  },
  sheetsApiClientOptions: {
    accessTokenProvider: async () => 'dry-token',
    fetchImpl: async (input, init) => {
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer dry-token')
      const url = new URL(String(input))
      if (url.pathname.endsWith('/delete-test')) {
        assert.equal(url.searchParams.get('fields'), 'sheets(properties(sheetId,title))')
        return Response.json({ sheets: [{ properties: { sheetId: 7, title: 'Other' } }, { properties: { sheetId: 0, title: 'Widgets' } }] })
      }
      if (url.pathname.includes('/values/')) {
        assert.equal(decodeURIComponent(url.pathname).split('/').at(-1), 'Widgets!A1:B')
        return failRead ? new Response('Unavailable', { status: 503 }) : Response.json({ values: grid })
      }
      assert.equal(url.pathname, '/v4/spreadsheets/delete-test:batchUpdate')
      assert.equal(init?.method, 'POST')
      const batch = JSON.parse(String(init?.body))
      requests.push(batch)
      return Response.json({ replies: batch.requests.map(() => ({})) })
    },
  },
})

assert.deepEqual(await repository.delete('X', 'staff'), { Id: 'X', Label: 'first' })
assert.deepEqual(requests, [{
  requests: [
    { deleteDimension: { range: { sheetId: 0, dimension: 'ROWS', startIndex: 4, endIndex: 5 } } },
    { deleteDimension: { range: { sheetId: 0, dimension: 'ROWS', startIndex: 1, endIndex: 2 } } },
  ],
}])
grid = [['Label', 'Id'], ['different key', 'Z']]
await assert.rejects(repository.delete('X', 'staff'), /No row found/)
failRead = true
await assert.rejects(repository.delete('X', 'staff'), { name: 'WriteTransportError', operation: 'readRange' })
assert.equal(requests.length, 1)

process.env.INVOICES_SPREADSHEET_ID = 'invoice-delete-test'
const deletedIndexes: number[][] = []
SheetsApiClient.prototype.readSheetId = async () => 42
SheetsApiClient.prototype.readRange = async () => [
  Object.keys(invoiceItemsRowSchema.shape),
  ['INV-A', 'line0001'],
  ['INV-B', 'line0002'],
  ['INV-A'],
]
SheetsApiClient.prototype.deleteRows = async (sheetId, indexes) => {
  assert.equal(sheetId, 42)
  deletedIndexes.push([...indexes])
}
await getInvoiceItemsRepository().deleteByInvoiceNumber('INV-A')
assert.deepEqual(deletedIndexes, [[1, 3]], 'legacy item rows without IDs are deleted with the rest of the draft')
console.log('Sheet repository deletion dry test passed')
