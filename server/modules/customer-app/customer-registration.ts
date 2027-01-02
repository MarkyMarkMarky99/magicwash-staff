import { getCustomerIdMappingRepository } from '../../sheets/CustomerIDMapping/CustomerIDMapping.repository.js'
import { customerRegistrationApi, customerProfileSchema } from '../../../contracts/customer-app/customer-app-api.schema.js'
import { ApiError } from '../../shared/http/api-error.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import { customerIdentities, CUSTOMER_REGISTRATION_ACTOR, type CustomerIdentity } from '../../shared/repositories/customer-identity.repository.js'
import { createCustomersTransactionRepository, customersStore } from '../../sheets/Customers/Customers.repository.js'
import { CustomerRegistrationService } from '../customers/customer-registration.service.js'
import { requireAvailableCustomerPhone } from '../customers/customer-phone.js'
import { customerNotices } from './customer-notices.js'

export class CustomerAppRegistration {
  constructor(
    private readonly registration = new CustomerRegistrationService(),
    private readonly identities = customerIdentities,
    private readonly notices = customerNotices,
    private readonly requireStore = () => {
      if (customersStore() !== 'supabase') throw ApiError.internal('Customer registration store is unavailable')
    },
  ) {}

  async register(identity: CustomerIdentity, payload: unknown, sendWelcome = true) {
    const input = parseOrThrow(customerRegistrationApi.request.create, payload)
    this.requireStore()
    const profile = await this.registration.create({
      ...input, lineId: identity.lineUserId, updatedBy: CUSTOMER_REGISTRATION_ACTOR,
    }, async (row) => {
      await this.identities.register(identity, row.CustomerID, row.Phone ?? '', row.CustomerIndex, async (client) => {
        const customers = createCustomersTransactionRepository(client)
        const rows = await customers.read()
        requireAvailableCustomerPhone(rows, input.phone)
        if (rows.some((existing) => existing.CustomerIndex?.trim().toLowerCase() === row.CustomerIndex.trim().toLowerCase())) {
          throw ApiError.conflict('Customer code already claimed')
        }
        await customers.append(row)
      })
    }).catch((error: unknown) => {
      if (error instanceof ApiError && (error.details as { code?: string } | undefined)?.code === 'duplicate_phone') {
        throw ApiError.conflict('This phone number is already registered. Please request an account link.', { code: 'duplicate_phone', canRequestLink: true })
      }
      throw error
    })
    await this.notices.registered(profile, identity.lineUserId, sendWelcome)
    return customerProfileSchema.parse(profile)
  }
}

export const customerRegistration = new CustomerAppRegistration(new CustomerRegistrationService({
  mapping: () => {
    const sheet = getCustomerIdMappingRepository()
    return { read: () => sheet.readFresh(), update: (label, patch) => sheet.update(label, patch) }
  },
}))
