import { z } from 'zod'
import type { SheetContract } from '../../shared/contracts/sheet-contract.js'

export const credentialsRowSchema = z.object({
  StaffId: z.string().min(1),
  KeyHash: z.string().regex(/^[0-9a-f]{64}$/),
  IssuedAt: z.string(),
  IssuedBy: z.string(),
})

export type CredentialsRow = z.infer<typeof credentialsRowSchema>

export const credentialsDbContract = {
  row: credentialsRowSchema,
  primaryKey: 'StaffId',
  sheetName: 'Credentials',
  spreadsheetId: 'STAFF_SPREADSHEET_ID',
  writes: { append: true, update: true, delete: false },
} satisfies SheetContract
