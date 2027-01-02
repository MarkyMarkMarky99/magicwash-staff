import { orderFormDbContract } from '../../sheets/OrderForm/OrderForm.db-contract.js'
import { orderItemFormsDbContract } from '../../sheets/OrderItemForms/OrderItemForms.db-contract.js'
import { invoicesDbContract } from '../../sheets/Invoices/Invoices.db-contract.js'
import { invoiceItemsDbContract } from '../../sheets/InvoiceItems/InvoiceItems.db-contract.js'
import { paymentsDbContract } from '../../sheets/Payments/Payments.db-contract.js'
import { deriveGVizColumns } from '../../shared/repositories/utils/gviz-query.builder.js'
import { fetchGVizRows } from '../../shared/repositories/utils/gviz-reader.js'
import { requireEnv } from '../../shared/utils/env.js'
import type { SourceRow } from './customer-read.mapper.js'

import { laundryPhotosDbContract } from '../../sheets/LaundryPhotos/LaundryPhotos.db-contract.js'

const customerReadDefinitions = {
  orders: { contract: orderFormDbContract, fields: 'id order_number customer_id received_date due_date service_type status quantity note invoice_id'.split(' ') },
  orderItems: { contract: orderItemFormsDbContract, fields: 'id order_id item_id description quantity price credits_used category service_type special_instructions'.split(' ') },
  invoices: { contract: invoicesDbContract, fields: 'invoice_number status billing_type billing_period_start billing_period_end issued_date due_date customer_id customer adjustments deleted_at'.split(' ') },
  invoiceItems: { contract: invoiceItemsDbContract, fields: 'invoice_number item_no source_order_id source_item_id service_type description quantity unit unit_price subtotal adjustments net_total'.split(' ') },
  photos: { contract: laundryPhotosDbContract, fields: 'order_id image_url notes deleted_at is_active'.split(' ') },
  payments: { contract: paymentsDbContract, fields: 'invoice_number amount method status paid_at proof_url created_at deleted_at'.split(' ') },
}

class SourceDate extends Date {
  constructor(readonly gviz: string, parts: number[]) {
    super(Date.UTC(parts[0]!, parts[1]!, parts[2]!, (parts[3] ?? 0) - 7, parts[4] ?? 0, parts[5] ?? 0))
  }
}

export function sourceCell(value: unknown): unknown {
  if (typeof value === 'string') {
    const match = /^Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+),(\d+))?\)$/.exec(value)
    if (match) return new SourceDate(value, match.slice(1).map((part) => Number(part ?? 0)))
  }
  return value ?? ''
}

export type CustomerReadSourceName = keyof typeof customerReadDefinitions
export type CustomerReadReader = { read(fresh?: boolean): Promise<SourceRow[]> }
export type CustomerReadSources = Record<CustomerReadSourceName, () => CustomerReadReader>

export async function readCustomerReadSource(name: CustomerReadSourceName): Promise<SourceRow[]> {
  const { contract, fields } = customerReadDefinitions[name]
  const columns = deriveGVizColumns(contract.row)
  const selected = Object.fromEntries(fields.map((field) => [field, columns[field]!]))
  const rows = await fetchGVizRows({
    spreadsheetId: requireEnv(contract.spreadsheetId), sheetName: contract.sheetName,
    columns: selected, query: `select ${Object.values(selected).join(',')}`,
    requireSelectedColumns: name === 'orders',
  })
  return rows.map((row) => Object.fromEntries(fields.map((field) => [field, sourceCell(row[field])])))
}

export function createCustomerReadSources(
  load: (name: CustomerReadSourceName) => Promise<SourceRow[]> = readCustomerReadSource,
  clock: () => number = Date.now,
): CustomerReadSources {
  const cache = new Map<CustomerReadSourceName, { rows: SourceRow[]; expires: number }>()
  const pending = new Map<CustomerReadSourceName, Promise<SourceRow[]>>()
  return Object.fromEntries(Object.keys(customerReadDefinitions).map((key) => {
    const name = key as CustomerReadSourceName
    return [name, () => ({ read: (fresh = false) => {
      if (fresh) return load(name)
      const cached = cache.get(name)
      if (cached && cached.expires > clock()) return Promise.resolve(cached.rows)
      const inflight = pending.get(name)
      if (inflight) return inflight
      const request = Promise.resolve().then(() => load(name)).then((rows) => {
        cache.set(name, { rows, expires: clock() + 60_000 })
        return rows
      }).finally(() => pending.delete(name))
      pending.set(name, request)
      return request
    } })]
  })) as CustomerReadSources
}

export const customerReadSources = createCustomerReadSources()
