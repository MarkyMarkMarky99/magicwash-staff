import {
  botAppointmentResultSchema, botCancelSchema, botCardAccountSchema, botCardContextSchema,
  botMoveSchema, botPickupSchema, botRegistrationSchema,
} from '../../../contracts/customer-links/customer-bot-cards.schema.js'
import { linkAcknowledgement } from '../../../contracts/customer-links/customer-links-api.schema.js'
import { ApiError } from '../../shared/http/api-error.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import { customerIdentities } from '../../shared/repositories/customer-identity.repository.js'
import { customerBooking } from '../customer-app/customer-booking.js'
import { customerRegistration } from '../customer-app/customer-registration.js'
import { botAccountScope, customerLinks } from './customer-links.service.js'

export class CustomerBotCards {
  constructor(
    private readonly identities = customerIdentities,
    private readonly booking = customerBooking,
    private readonly registration = customerRegistration,
    private readonly links = customerLinks,
    private readonly profile: (id: string) => Promise<{ customerName: string; address: string | null }> = async (id) => {
      const { customerService } = await import('../customers/customer.module.js')
      return customerService.getById(id)
    },
  ) {}

  async context(secret: unknown, payload: unknown) {
    botAccountScope(secret, true)
    const { userId } = parseOrThrow(botCardAccountSchema, payload)
    const { identity, held } = await this.identities.lineCardAccount(userId)
    if (!identity?.customerId) return botCardContextSchema.parse({ linkState: held ? 'waiting_for_approval' : 'unlinked' })
    const options = await this.booking.cardOptions(identity.customerId)
    const profile = await this.profile(identity.customerId)
    return botCardContextSchema.parse({ linkState: 'linked', profile, ...options })
  }

  async register(secret: unknown, payload: unknown) {
    botAccountScope(secret, true)
    const { userId, ...registration } = parseOrThrow(botRegistrationSchema, payload)
    const { identity, held } = await this.identities.lineCardAccount(userId)
    if (identity?.customerId) return { linkState: 'linked' as const }
    if (held) return linkAcknowledgement
    const pending = identity ?? await this.identities.signIn(userId)
    if (pending.customerId) return { linkState: 'linked' as const }
    if (!pending.canRegister) return linkAcknowledgement
    try {
      await this.registration.register(pending, registration, false)
      return { linkState: 'linked' as const }
    } catch (error) {
      if (error instanceof ApiError && (error.details as { code?: string } | undefined)?.code === 'duplicate_phone') {
        return this.links.fromDuplicateRegistration(pending, registration.phone, registration.customerName)
      }
      throw error
    }
  }

  async pickup(secret: unknown, payload: unknown) {
    botAccountScope(secret, true)
    const { userId, ...pickup } = parseOrThrow(botPickupSchema, payload)
    return botAppointmentResultSchema.parse(await this.booking.create(await this.linked(userId), {
      ...pickup, appointmentType: 'PICKUP',
    }))
  }

  async move(secret: unknown, payload: unknown) {
    botAccountScope(secret, true)
    const { userId, ...edit } = parseOrThrow(botMoveSchema, payload)
    return botAppointmentResultSchema.parse(await this.booking.move(await this.linked(userId), edit))
  }

  async cancel(secret: unknown, payload: unknown) {
    botAccountScope(secret, true)
    const { userId, ...edit } = parseOrThrow(botCancelSchema, payload)
    return botAppointmentResultSchema.parse(await this.booking.cancel(await this.linked(userId), edit))
  }

  private async linked(userId: string) {
    const { identity, held } = await this.identities.lineCardAccount(userId)
    if (!identity?.customerId) throw ApiError.forbidden('A linked account is required', {
      linkState: held ? 'waiting_for_approval' : 'unlinked',
    })
    return identity
  }
}

export const customerBotCards = new CustomerBotCards()
