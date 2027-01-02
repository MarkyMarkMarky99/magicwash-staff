import { z } from 'zod'

export const sheetSyncResponseSchema = z.object({
  imported: z.number(),
  updated: z.number(),
  appended: z.number(),
  failed: z.array(z.string()),
})
