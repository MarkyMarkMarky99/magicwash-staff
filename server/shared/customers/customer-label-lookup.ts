import { getCustomersRepository } from '../../sheets/Customers/Customers.repository.js'

type CustomerLabels = { customerName: string | null; customerIndex: string | null }
type CustomerLabelLookup = (customerId: string | null) => CustomerLabels

const CACHE_TTL_MS = 60_000
const missingLabels: CustomerLabels = { customerName: null, customerIndex: null }
let cached: { lookup: CustomerLabelLookup; expiresAt: number } | undefined
let inFlight: Promise<CustomerLabelLookup> | undefined

export function invalidateCustomerLabelCache(): void {
  cached = undefined
  inFlight = undefined
}

async function loadCustomerLabelLookup(): Promise<CustomerLabelLookup> {
  const rows = await getCustomersRepository().read({ select: ['CustomerID', 'CustomerName', 'CustomerIndex'] })
  const labels = new Map<string, CustomerLabels>()
  for (const row of rows) {
    const id = labelText(row.CustomerID)
    if (!id) continue
    labels.set(id, { customerName: labelText(row.CustomerName), customerIndex: labelText(row.CustomerIndex) })
  }
  return customerId => {
    const id = labelText(customerId)
    return (id ? labels.get(id) : undefined) ?? missingLabels
  }
}

// GViz can return a number for a string column such as CustomerIndex.
function labelText(value: unknown): string | null {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() || null : null
}

export function getCustomerLabelLookup(): Promise<CustomerLabelLookup> {
  if (cached && Date.now() < cached.expiresAt) return Promise.resolve(cached.lookup)
  if (!inFlight) {
    const pending = loadCustomerLabelLookup().then(lookup => {
      if (inFlight === pending) cached = { lookup, expiresAt: Date.now() + CACHE_TTL_MS }
      return lookup
    }).catch(error => {
      console.error('Unable to load customer display labels', error)
      return () => missingLabels
    }).finally(() => {
      if (inFlight === pending) inFlight = undefined
    })
    inFlight = pending
  }
  return inFlight
}
