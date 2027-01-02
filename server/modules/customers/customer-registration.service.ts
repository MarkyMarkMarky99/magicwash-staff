import type { z } from 'zod'
import { customerApiContract } from '../../../contracts/customers/customer-api.schema.js'
import { generateShortId } from '../../../shared/utils/id.js'
import { ApiError } from '../../shared/http/api-error.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import type { TableRepository } from '../../shared/repositories/table-repository.js'
import { classifySheetWriteFailure } from '../../shared/repositories/write-failure.js'
import { formatBangkokTimestamp } from '../../shared/utils/bangkok-timestamp.js'
import { customerIdMappingRowSchema } from '../../sheets/CustomerIDMapping/CustomerIDMapping.db-contract.js'
import { getCustomerIdMappingRepository } from '../../sheets/CustomerIDMapping/CustomerIDMapping.repository.js'
import { customersRowSchema } from '../../sheets/Customers/Customers.db-contract.js'
import { getCustomersRepository } from '../../sheets/Customers/Customers.repository.js'
import { requireAvailableCustomerPhone } from './customer-phone.js'

type CustomerRow = z.infer<typeof customersRowSchema>
type MappingRow = z.infer<typeof customerIdMappingRowSchema>
type CustomerResponse = z.infer<typeof customerApiContract.response.create>

export interface CustomerRegistrationOptions {
  customers?: () => Pick<TableRepository<CustomerRow>, 'read' | 'append'>
  mapping?: () => Pick<TableRepository<MappingRow>, 'read'> & {
    update(label: string, patch: Pick<MappingRow, 'CustomerID'>): Promise<MappingRow>
  }
  generateId?: () => string
  random?: () => number
  now?: () => Date
}

export class CustomerRegistrationService {
  private readonly customers: NonNullable<CustomerRegistrationOptions['customers']>
  private readonly mapping: NonNullable<CustomerRegistrationOptions['mapping']>
  private readonly generateId: () => string
  private readonly random: () => number
  private readonly now: () => Date
  private readonly customerClaims = new Set<string>()

  constructor(options: CustomerRegistrationOptions = {}) {
    this.customers = options.customers ?? getCustomersRepository
    this.mapping = options.mapping ?? getCustomerIdMappingRepository
    this.generateId = options.generateId ?? generateShortId
    this.random = options.random ?? Math.random
    this.now = options.now ?? (() => new Date())
  }

  async create(payload: unknown, persist?: (row: CustomerRow) => Promise<void>): Promise<CustomerResponse> {
    const data = parseOrThrow(customerApiContract.request.create, payload)
    const customerId = this.generateId()
    const customers = this.customers()
    const mapping = this.mapping()
    const rows = await customers.read()
    requireAvailableCustomerPhone(rows, data.phone)

    const usedLabels = new Set(rows.map((row) => String(row.CustomerIndex ?? '').trim().toLowerCase()))
    const labels = (await mapping.read()).filter((row) =>
      row.CustomerLabel && (row.CustomerID == null || row.CustomerID === '')
      && !usedLabels.has(String(row.CustomerLabel).trim().toLowerCase())
      && (!persist || !this.customerClaims.has(row.CustomerLabel)),
    )
    if (labels.length === 0) throw ApiError.conflict('No customer labels available')
    const label = labels[Math.floor(this.random() * labels.length)].CustomerLabel!
    if (persist) this.customerClaims.add(label)
    try {
      await mapping.update(label, { CustomerID: customerId })
      return await this.save(data, customers, mapping, customerId, label, persist)
    } finally {
      if (persist) this.customerClaims.delete(label)
    }
  }

  private async save(
    data: z.infer<typeof customerApiContract.request.create>,
    customers: ReturnType<NonNullable<CustomerRegistrationOptions['customers']>>,
    mapping: ReturnType<NonNullable<CustomerRegistrationOptions['mapping']>>,
    customerId: string,
    label: string,
    persist?: (row: CustomerRow) => Promise<void>,
  ): Promise<CustomerResponse> {
    const timestamp = formatBangkokTimestamp(this.now())
    const row: CustomerRow = {
      Timestamp: timestamp,
      CustomerID: customerId,
      CustomerIndex: label,
      CustomerName: data.customerName,
      Phone: data.phone,
      Address: data.address ?? null,
      Location: data.location ?? null,
      RegisteredDate: data.registeredDate ?? timestamp.slice(0, 10),
      Facebook: data.facebook ?? null,
      Line: data.lineId ?? null,
      Whatsapp: data.whatsapp ?? null,
      Email: data.email ?? null,
      CustomerType: data.customerType ?? null,
      Source: data.source ?? null,
      ScheduledDays: null,
      LastVisitDate: null,
      PreferredContactMethod: null,
      UpdatedAt: null,
      UpdatedBy: data.updatedBy,
      DeletedAt: null,
      PriceGroup: data.priceGroup ?? null,
    }

    try {
      if (persist) await persist(row)
      else await customers.append(row)
    } catch (error) {
      if (!(persist && error instanceof ApiError) && classifySheetWriteFailure(error).certainty !== 'rejected') throw error
      try {
        if (!persist) {
          await mapping.update(label, { CustomerID: '' })
        } else if ((await mapping.read()).some((entry) =>
          entry.CustomerLabel === label && entry.CustomerID === customerId)) {
          const owner = (await customers.read()).find((customer) =>
            customer.CustomerIndex?.trim().toLowerCase() === label.trim().toLowerCase())
          await mapping.update(label, { CustomerID: owner?.CustomerID ?? '' })
        }
      } catch {
        throw error
      }
      throw error
    }

    return {
      customerId,
      customerIndex: label,
      customerName: row.CustomerName,
      phone: row.Phone,
      address: row.Address,
      location: row.Location,
      customerType: row.CustomerType,
      registeredDate: row.RegisteredDate,
      facebook: row.Facebook,
      lineId: row.Line,
      whatsapp: row.Whatsapp,
      email: row.Email,
      priceGroup: row.PriceGroup,
    }
  }
}
