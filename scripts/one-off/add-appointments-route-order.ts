// Adds the RouteOrder header (column S) to the live Appointments sheet.
// Dry run: npx tsx --env-file=.env.local scripts/one-off/add-appointments-route-order.ts
// Write:   npx tsx --env-file=.env.local scripts/one-off/add-appointments-route-order.ts --write
import { appointmentsDbContract } from '../../server/sheets/Appointments/Appointments.db-contract.js'
import { getGoogleAccessToken } from '../../server/shared/repositories/google-auth.js'

const write = process.argv.includes('--write')
const expected = Object.keys(appointmentsDbContract.row.shape)
const previous = expected.slice(0, -1)
const newHeader = expected[expected.length - 1]

async function main() {
  const spreadsheetId = process.env.APPOINTMENTS_SPREADSHEET_ID
  if (!spreadsheetId) throw new Error('APPOINTMENTS_SPREADSHEET_ID is required')
  if (newHeader !== 'RouteOrder') throw new Error(`Unexpected last column: ${newHeader}`)
  const token = await getGoogleAccessToken()
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`
  const request = async (url: string, init?: RequestInit) => {
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } })
    if (!res.ok) throw new Error(`Sheets API ${res.status}: ${(await res.text()).slice(0, 400)}`)
    return res.json()
  }
  const read = async () => {
    const meta = await request(`${base}?fields=sheets.properties`)
    const tab = meta.sheets.map((s: { properties: unknown }) => s.properties)
      .find((p: { title: string }) => p.title === appointmentsDbContract.sheetName)
    if (!tab) throw new Error('Appointments tab not found')
    const values = await request(`${base}/values/Appointments!1:1`)
    return { sheetId: tab.sheetId as number, columnCount: tab.gridProperties.columnCount as number, header: (values.values?.[0] ?? []) as string[] }
  }

  const before = await read()
  console.log('before', before)
  if (before.header.join() === expected.join()) {
    console.log('already done')
    return
  }
  // The live grid is wider than the contract; only the header is added.
  if (before.header.join() !== previous.join() || before.columnCount < expected.length) {
    throw new Error('Live header or grid width is not the expected previous layout; nothing written')
  }
  const column = await request(`${base}/values/Appointments!S:S`)
  if (column.values?.length) throw new Error('Column S already holds values; nothing written')
  if (!write) {
    console.log(`dry run: would write "${newHeader}" to S1`)
    return
  }
  await request(`${base}/values/Appointments!S1?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values: [[newHeader]] }),
  })
  console.log('after', await read())
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
