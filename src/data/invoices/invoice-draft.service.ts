import { z } from 'zod'
import type {
  InvoiceDraftApproveResponse,
  InvoiceDraftDeleteResponse,
} from '@contracts/invoices/invoice-api.schema'
import { apiDelete, apiPost } from '@/shared/api/api-client'
import { invalidate } from '@/shared/api/response-cache'
import { normalizeInvoiceNumber } from './invoice-detail.service'

export async function approveInvoiceDraft(invoiceNumber: string): Promise<InvoiceDraftApproveResponse> {
  const number = encodeURIComponent(normalizeInvoiceNumber(invoiceNumber))
  const result = await apiPost<InvoiceDraftApproveResponse>(`/api/invoice-drafts/${number}/approve`, {
    data: undefined,
    requestSchema: z.void(),
  })
  invalidate('/api/invoices')
  invalidate('/api/invoice-items')
  if (result.orderLinked) invalidate('/api/work-orders')
  return result
}

export async function deleteInvoiceDraft(invoiceNumber: string): Promise<void> {
  const number = encodeURIComponent(normalizeInvoiceNumber(invoiceNumber))
  await apiDelete<InvoiceDraftDeleteResponse>(`/api/invoice-drafts/${number}`)
  invalidate('/api/invoices')
}
