import { z } from 'zod'
import type { ModuleApiContract } from '../shared/module-api-contract.js'

export const customerLinkStateSchema = z.enum(['linked', 'unlinked'])

export const magicLinkIssueSchema = z.object({ userId: z.string().min(1).max(64) }).strict()
export const magicLinkIssueResultSchema = z.discriminatedUnion('linkState', [
  z.object({ linkState: z.literal('linked'), url: z.string().url() }),
  z.object({ linkState: z.literal('unlinked'), url: z.null() }),
])
export const magicLinkExchangeSchema = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict()
export const magicLinkExchangeResultSchema = z.object({ customToken: z.string(), linkState: z.literal('linked') })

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
