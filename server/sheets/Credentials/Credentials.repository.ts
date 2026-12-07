import { SheetsApiClient } from '../../shared/repositories/sheets-api.client.js'
import { requireEnv } from '../../shared/utils/env.js'
import { credentialsDbContract, credentialsRowSchema, type CredentialsRow } from './Credentials.db-contract.js'

const columns = Object.keys(credentialsRowSchema.shape) as (keyof CredentialsRow)[]
const { sheetName, spreadsheetId } = credentialsDbContract

function client(): SheetsApiClient {
  return new SheetsApiClient({ spreadsheetId: requireEnv(spreadsheetId), sheetName })
}

async function readRows(sheets: SheetsApiClient) {
  const [header, ...rows] = await sheets.readRange('A:D', { valueRenderOption: 'UNFORMATTED_VALUE' })
  if (!header || columns.some((column, index) => header[index] !== column)) {
    throw new Error('Credentials header must match the contract columns A:D')
  }
  return rows
}

export async function readCredentials(): Promise<CredentialsRow[]> {
  const byStaffId = new Map<string, CredentialsRow>()
  for (const cells of await readRows(client())) {
    const row = credentialsRowSchema.safeParse(Object.fromEntries(columns.map((column, index) => [
      column, String(cells[index] ?? '').trim(),
    ])))
    if (row.success) byStaffId.set(row.data.StaffId.toLowerCase(), row.data)
  }
  return [...byStaffId.values()]
}

export async function upsertCredentials(row: CredentialsRow): Promise<void> {
  const sheets = client()
  const rows = await readRows(sheets)
  const id = row.StaffId.toLowerCase()
  const matches = rows.flatMap((cells, index) =>
    String(cells[0] ?? '').trim().toLowerCase() === id ? [index + 2] : [])
  const values = columns.map((column) => row[column])
  if (matches.length === 0) {
    await sheets.appendRows([values], 'RAW', columns.length)
    return
  }
  const [first, ...duplicates] = matches
  await sheets.updateCells([
    { range: `${sheetName}!A${first}:D${first}`, values: [values] },
    ...duplicates.map((index) => ({ range: `${sheetName}!A${index}:D${index}`, values: [['', '', '', '']] })),
  ], 'RAW')
}
