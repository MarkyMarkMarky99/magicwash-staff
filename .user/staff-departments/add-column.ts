// One-off: add the Departments header (column J) to the Staff sheet, widening the grid if needed.
import { getGoogleAccessToken } from '../../server/shared/repositories/google-auth.js'
const id = process.env.STAFF_SPREADSHEET_ID!
const token = await getGoogleAccessToken()
const api = (path: string, init: RequestInit = {}) => fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }).then(async r => { const b = await r.json(); if (!r.ok) throw new Error(JSON.stringify(b)); return b })
const meta = await api('?fields=sheets.properties')
const sheet = meta.sheets.find((s: any) => s.properties.title === 'Staff').properties
const header = (await api(`/values/${encodeURIComponent('Staff!1:1')}`)).values[0]
console.log('grid columns', sheet.gridProperties.columnCount, 'header', header.join('|'))
if (header.includes('Departments')) { console.log('already present'); process.exit(0) }
if (header.length !== 9 || header[8] !== 'StartDate') throw new Error('unexpected header; not touching')
if (sheet.gridProperties.columnCount < 10) {
  await api(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [{ appendDimension: { sheetId: sheet.sheetId, dimension: 'COLUMNS', length: 10 - sheet.gridProperties.columnCount } }] }) })
  console.log('grid widened to 10')
}
await api(`/values/${encodeURIComponent('Staff!J1')}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: [['Departments']] }) })
console.log('after', (await api(`/values/${encodeURIComponent('Staff!1:1')}`)).values[0].join('|'))
