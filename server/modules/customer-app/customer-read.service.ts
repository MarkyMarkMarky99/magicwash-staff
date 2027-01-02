import { ApiError } from '../../shared/http/api-error.js'
import { assembleCustomerInvoices, assembleCustomerOrders, type SourceRow } from './customer-read.mapper.js'
import { customerReadSources, type CustomerReadSources } from './customer-read.source.js'

function cellId(value: unknown): string {
  return typeof value === 'number' ? String(value).replace('e', 'E') : String(value ?? '').trim()
}

export function orderIsClosed(status: unknown): boolean {
  const value = String(status ?? '').trim().toUpperCase()
  return value === 'COMPLETED' || value === 'CANCELLED'
}

function belongsTo(row: SourceRow, field: string, id: string): boolean {
  return id !== '' && cellId(row[field]) === id
}

function selectUnique(rows: SourceRow[], field: string, include: (row: SourceRow) => boolean) {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const id = cellId(row[field])
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return rows.filter((row) => counts.get(cellId(row[field])) === 1 && include(row))
}

function directImage(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') return null
    const id = url.searchParams.get('id')
    return url.hostname === 'drive.google.com' && url.pathname === '/thumbnail' && id
      ? 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(id) : url.href
  } catch {
    return null
  }
}

export class CustomerReadService {
  constructor(private readonly sources: CustomerReadSources = customerReadSources, private readonly now = () => new Date()) {}

  async hasOpenOrder(customerId: string): Promise<boolean> {
    const orders = await this.sources.orders().read(true)
    return orders.some(row => cellId(row.id) !== '' && belongsTo(row, 'customer_id', customerId)
      && !orderIsClosed(row.status))
  }

  async orders(customerId: string, id?: string) {
    const [allOrders, items, photos] = await Promise.all([
      this.sources.orders().read(), this.sources.orderItems().read(), this.sources.photos().read(),
    ])
    const orders = selectUnique(allOrders, 'id', (row) => belongsTo(row, 'customer_id', customerId)
      && (id === undefined || belongsTo(row, 'id', id)))
    return assembleCustomerOrders(orders, items, this.now(), id !== undefined).flatMap((order) => {
      if (!order.orderId) return []
      return [{
        ...order,
        photos: photos.flatMap((photo) => {
          if (!belongsTo(photo, 'order_id', order.orderId!) || photo.deleted_at || photo.is_active === false) return []
          const imageUrl = directImage(photo.image_url)
          return imageUrl ? [{ imageUrl, label: String(photo.notes ?? '') }] : []
        }),
      }]
    }).sort((left, right) => String(right.receivedDate ?? '').localeCompare(String(left.receivedDate ?? '')))
  }

  async order(customerId: string, id: string) {
    const matches = await this.orders(customerId, id)
    if (matches.length !== 1) throw ApiError.notFound()
    return matches[0]!
  }

  async invoices(customerId: string) {
    return this.readInvoices((invoice) => belongsTo(invoice, 'customer_id', customerId))
  }

  async invoice(number: string, customerId?: string) {
    const matches = await this.readInvoices((invoice) => belongsTo(invoice, 'invoice_number', number)
      && (customerId === undefined || belongsTo(invoice, 'customer_id', customerId)), true)
    if (matches.length !== 1) throw ApiError.notFound()
    return matches[0]!
  }

  private async readInvoices(filter: (invoice: SourceRow) => boolean, fresh = false) {
    const [allInvoices, items, payments] = await Promise.all([
      this.sources.invoices().read(fresh), this.sources.invoiceItems().read(fresh), this.sources.payments().read(fresh),
    ])
    const invoices = selectUnique(allInvoices, 'invoice_number', (invoice) =>
      String(invoice.status ?? '').trim().toUpperCase() !== 'DRAFT' && filter(invoice))
    return assembleCustomerInvoices(invoices, items, payments, this.now())
      .sort((left, right) => String(right.issuedDate ?? '').localeCompare(String(left.issuedDate ?? '')))
  }
}

export const customerReads = new CustomerReadService()
