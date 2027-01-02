import { customerLinks } from '../customer-links/customer-links.service.js'
import { paymentSlips } from '../payments/payment-slip.service.js'
import { normalizeSheetDate } from '../../../shared/utils/bangkok-datetime.js'
import { customersStore } from '../../sheets/Customers/Customers.repository.js'
import { customerAppointmentsApi, customerMeSchema, customerResourceIdSchema } from '../../../contracts/customer-app/customer-app-api.schema.js'
import { customerInvoicesApi, customerOrdersApi } from '../../../contracts/customer-app/customer-read-api.schema.js'
import { ApiError } from '../../shared/http/api-error.js'
import { ApiHandler, type ApiHandlerRequest } from '../../shared/http/api-handler.js'
import { created, ok } from '../../shared/http/response.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import { customerService } from '../customers/customer.module.js'
import { customerBooking } from './customer-booking.js'
import { customerReads } from './customer-read.service.js'
import { customerRegistration } from './customer-registration.js'

function customerId(req: ApiHandlerRequest): string {
  if (!req.customer?.customerId) throw ApiError.forbidden()
  return req.customer.customerId
}

export const customerAppRoutes = {
  collection: new ApiHandler({}),
  namedItems: {
    me: new ApiHandler({
      GET: async ({ customer }) => {
        if (!customer) throw ApiError.unauthorized()
        if (!customer.customerId) {
          return ok(customerMeSchema.parse({ linkState: 'unlinked', canRegister: customer.canRegister, profile: null }))
        }
        if (customersStore() !== 'supabase') throw ApiError.internal('Customer profile store is unavailable')
        const profile = await customerService.getById(customer.customerId)
        return ok(customerMeSchema.parse({
          linkState: 'linked', canRegister: customer.canRegister,
          profile: { ...profile, registeredDate: normalizeSheetDate(profile.registeredDate) },
        }))
      },
    }),
    'link-requests': new ApiHandler({
      POST: async ({ customer, body }) => {
        if (!customer || !('lineUserId' in customer)) throw ApiError.unauthorized()
        return ok(await customerLinks.fromApp(customer, body))
      },
    }),
    slips: new ApiHandler({
      POST: async req => ok(await paymentSlips.forCustomer(customerId(req), req.body)),
    }),
    registration: new ApiHandler({
      POST: async ({ body, customer }) => {
        if (!customer || !('lineUserId' in customer)) throw ApiError.unauthorized()
        return created(await customerRegistration.register(customer, body))
      },
    }),
    appointments: new ApiHandler({
      GET: async (req) => {
        parseOrThrow(customerAppointmentsApi.query.list, req.query)
        return ok(await customerBooking.list(customerId(req)))
      },
      POST: async ({ body, customer }) => {
        if (!customer) throw ApiError.unauthorized()
        return created(await customerBooking.create(customer, body))
      },
    }),
    'move-appointment': new ApiHandler({
      POST: async ({ body, customer }) => {
        if (!customer) throw ApiError.unauthorized()
        return ok(await customerBooking.move(customer, body))
      },
    }),
    'cancel-appointment': new ApiHandler({
      POST: async ({ body, customer }) => {
        if (!customer) throw ApiError.unauthorized()
        return ok(await customerBooking.cancel(customer, body))
      },
    }),
    orders: new ApiHandler({
      GET: async (req) => {
        parseOrThrow(customerOrdersApi.query.list, req.query)
        return ok(await customerReads.orders(customerId(req)))
      },
    }),
    invoices: new ApiHandler({
      GET: async (req) => {
        parseOrThrow(customerInvoicesApi.query.list, req.query)
        return ok(await customerReads.invoices(customerId(req)))
      },
    }),
  },
  nestedItems: {
    orders: new ApiHandler({
      GET: async (req) => {
        parseOrThrow(customerOrdersApi.query.list, req.query)
        return ok(await customerReads.order(customerId(req), parseOrThrow(customerResourceIdSchema, req.params.id)))
      },
    }),
    invoices: new ApiHandler({
      GET: async (req) => {
        parseOrThrow(customerInvoicesApi.query.list, req.query)
        return ok(await customerReads.invoice(parseOrThrow(customerResourceIdSchema, req.params.id), customerId(req)))
      },
    }),
  },
}
