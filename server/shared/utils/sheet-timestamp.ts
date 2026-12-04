import { normalizeSheetTimestamp } from '../../../shared/utils/bangkok-datetime.js'

export function sheetTimestamp(value: unknown): string | null {
  // An unformatted Sheets datetime is a local calendar serial.
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value * 86400) * 1000)
    return date.toISOString().slice(0, 19).replace('T', ' ')
  }
  return normalizeSheetTimestamp(value) || null
}
