import { z } from 'zod'
import {
  approveLinkSchema,
  linkDecisionSchema,
  linkedAccountSchema,
  linkRequestListSchema,
  registerTelegramStaffSchema,
  unlinkLinkResultSchema,
} from '@contracts/customer-links/customer-links-api.schema'
import { apiSuccessSchema } from '@contracts/shared/api.schema'
import { apiDelete, apiGet, apiPost } from '@/shared/api/api-client'
import { invalidate } from '@/shared/api/response-cache'

export type LinkRequestDto = z.infer<typeof linkRequestListSchema>[number]
export type LinkMatchDto = LinkRequestDto['matches'][number]
export type LinkedAccountDto = z.infer<typeof linkedAccountSchema>
export type ApproveLinkInput = z.infer<typeof approveLinkSchema>
export type RegisterTelegramStaffInput = z.infer<typeof registerTelegramStaffSchema>

const REQUESTS_ENDPOINT = '/api/customer-link-requests'
const FRESH = { requireFresh: true, deduplicate: false }

function accountsEndpoint(customerId: string): string {
  return `/api/customers/${encodeURIComponent(customerId)}/linked-accounts`
}

export async function listLinkRequests(): Promise<LinkRequestDto[]> {
  return linkRequestListSchema.parse(await apiGet<unknown>(REQUESTS_ENDPOINT, FRESH))
}

async function decide(id: string, action: 'approve' | 'reject', data: unknown, requestSchema: z.ZodTypeAny): Promise<void> {
  await apiPost(`${REQUESTS_ENDPOINT}/${encodeURIComponent(id)}/${action}`, {
    data,
    requestSchema,
    responseSchema: apiSuccessSchema(linkDecisionSchema),
    acceptedStatuses: [200],
  })
  invalidate('/api/customers')
}

export function approveLinkRequest(id: string, input: ApproveLinkInput): Promise<void> {
  return decide(id, 'approve', input, approveLinkSchema)
}

export function rejectLinkRequest(id: string): Promise<void> {
  return decide(id, 'reject', {}, z.object({}).strict())
}

export async function registerTelegramApprover(input: RegisterTelegramStaffInput): Promise<void> {
  await apiPost(`${REQUESTS_ENDPOINT}/telegram-staff`, { data: input, requestSchema: registerTelegramStaffSchema })
}

export async function listLinkedAccounts(customerId: string): Promise<LinkedAccountDto[]> {
  return linkedAccountSchema.array().parse(await apiGet<unknown>(accountsEndpoint(customerId), FRESH))
}

export async function unlinkAccount(customerId: string, identityId: string): Promise<void> {
  unlinkLinkResultSchema.parse(await apiDelete<unknown>(`${accountsEndpoint(customerId)}/${encodeURIComponent(identityId)}`))
  invalidate('/api/customers')
}
