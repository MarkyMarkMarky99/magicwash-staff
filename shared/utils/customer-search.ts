export interface CustomerSearchFields {
  customerIndex?: unknown
  customerName?: unknown
  phone?: unknown
  address?: unknown
}

export function normalizeSearchKeyword(keyword: string): string {
  return keyword.trim().toLowerCase()
}

export function containsKeyword(value: unknown, keyword: string): boolean {
  return String(value ?? '').toLowerCase().includes(normalizeSearchKeyword(keyword))
}

export function normalizeCustomerPhoneForSearch(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '').replace(/^(?:66|0)+/, '')
}

export function matchesCustomerKeyword(customer: CustomerSearchFields, keyword: string): boolean {
  if (normalizeSearchKeyword(keyword) === '') return true
  const phoneKeyword = normalizeCustomerPhoneForSearch(keyword)
  return [customer.customerIndex, customer.customerName, customer.address]
    .some((value) => containsKeyword(value, keyword))
    || (phoneKeyword !== '' && normalizeCustomerPhoneForSearch(customer.phone).includes(phoneKeyword))
}
