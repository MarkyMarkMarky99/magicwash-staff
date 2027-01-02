import { z } from 'zod'
import type { ModuleApiContract } from '../shared/module-api-contract.js'

export const customerLinkStateSchema = z.enum(['linked', 'unlinked'])

export const customerAuthApiContract = {
  query: { list: z.never() },
  request: {
    create: z.object({ accessToken: z.string().min(1).max(4096).regex(/^\S+$/) }).strict(),
    update: z.never(),
  },
  response: {
    list: z.object({}).strict(),
    create: z.object({ customToken: z.string(), linkState: customerLinkStateSchema }),
  },
} satisfies ModuleApiContract
