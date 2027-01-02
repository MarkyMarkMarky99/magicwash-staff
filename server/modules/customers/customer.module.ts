import { customerLinkedAccountActions } from '../customer-links/customer-links.module.js'
import { bodyWithSessionActor } from '../../shared/http/session-actor.js'
import { z } from 'zod'
import { customerApiContract } from '../../../contracts/customers/customer-api.schema.js'
import { normalizeCustomerPhoneForSearch } from '../../../shared/utils/customer-search.js'
import { ReadQueryDTO } from '../../shared/dtos/read-query.dto.js'
import { BaseCrudService } from '../../shared/services/base-crud.service.js'
import type { ApiRowFromFieldMap } from '../../shared/repositories/base.repository.js'
import { createCrudRoutes } from '../../shared/http/crud-routes.js'
import { ApiError } from '../../shared/http/api-error.js'
import { ApiHandler } from '../../shared/http/api-handler.js'
import { created, ok, okPaged } from '../../shared/http/response.js'
import { createCustomersSheetCopy, customersStore, getCustomersRepository } from '../../sheets/Customers/Customers.repository.js'
import { customersRowSchema } from '../../sheets/Customers/Customers.db-contract.js'
import { CustomerRegistrationService } from './customer-registration.service.js'
import { CustomerSheetSync } from './customer-sheet-sync.js'
import { requireAvailableCustomerPhone } from './customer-phone.js'

type CustomerDbRow = z.infer<typeof customersRowSchema>

export const customerFieldMap = {
  Timestamp: 'timestamp',
  CustomerID: 'customerId',
  CustomerIndex: 'customerIndex',
  CustomerName: 'customerName',
  Phone: 'phone',
  Address: 'address',
  Location: 'location',
  RegisteredDate: 'registeredDate',
  Facebook: 'facebook',
  Line: 'lineId',
  Whatsapp: 'whatsapp',
  Email: 'email',
  CustomerType: 'customerType',
  Source: 'source',
  ScheduledDays: 'scheduledDays',
  LastVisitDate: 'lastVisitDate',
  PreferredContactMethod: 'preferredContactMethod',
  UpdatedAt: 'updatedAt',
  UpdatedBy: 'updatedBy',
  DeletedAt: 'deletedAt',
  PriceGroup: 'priceGroup',
} as const satisfies Record<keyof CustomerDbRow & string, string>

type CustomerApiRow = ApiRowFromFieldMap<CustomerDbRow, typeof customerFieldMap>
type CustomerListQuery = z.infer<typeof customerApiContract.query.list>
type CustomerCreate = z.infer<typeof customerApiContract.request.create>
type CustomerUpdate = z.infer<typeof customerApiContract.request.update>
type CustomerListResponse = z.infer<typeof customerApiContract.response.list>
type CustomerDetailResponse = z.infer<typeof customerApiContract.response.detail>
type CustomerCreateResponse = z.infer<typeof customerApiContract.response.create>
type CustomerUpdateResponse = z.infer<typeof customerApiContract.response.update>

type CustomerService = BaseCrudService<
  CustomerApiRow,
  CustomerListQuery,
  CustomerCreate,
  CustomerUpdate,
  CustomerListResponse,
  CustomerDetailResponse,
  CustomerCreateResponse,
  CustomerUpdateResponse,
  CustomerDbRow,
  typeof customerFieldMap
>

export const customerService: CustomerService = new BaseCrudService({
  repository: () => {
    const repository = getCustomersRepository()
    return {
      read: async (query?: ReadQueryDTO<Partial<CustomerDbRow>>) => {
        const phoneKeyword = normalizeCustomerPhoneForSearch(query?.search?.keyword)
        if (!query || !phoneKeyword) return repository.read(query)

        const [textMatches, sortedCustomers] = await Promise.all([
          repository.read(new ReadQueryDTO({ ...query, pagination: undefined })),
          repository.read(new ReadQueryDTO({ ...query, search: undefined, pagination: undefined })),
        ])
        const textMatchIds = new Set(textMatches.map((customer) => customer.CustomerID))
        const matches = sortedCustomers.filter((customer) =>
          textMatchIds.has(customer.CustomerID)
          || normalizeCustomerPhoneForSearch(customer.Phone).includes(phoneKeyword),
        )
        if (!query.pagination) return matches

        const { page, perPage } = query.pagination
        const start = (page - 1) * perPage
        return matches.slice(start, start + perPage)
      },
      append: repository.append.bind(repository),
      update: async (customerId: string, patch: Partial<CustomerDbRow>) => {
        if (typeof patch.Phone === 'string') {
          requireAvailableCustomerPhone(await repository.read(), patch.Phone, customerId)
        }
        return repository.update(customerId, patch)
      },
    }
  },
  api: customerApiContract,
  searchFields: ['customerIndex', 'customerName', 'address'],
  fieldMap: customerFieldMap,
})

export const customerRegistrationService = new CustomerRegistrationService()
const sheetSync = new CustomerSheetSync({ store: customersStore, table: getCustomersRepository, sheet: createCustomersSheetCopy })
const crudRoutes = createCrudRoutes(customerService, customerApiContract, { create: ['updatedBy'], update: ['updatedBy'] })
export const customerRoutes = {
  ...crudRoutes,
  itemActions: customerLinkedAccountActions,
  item: new ApiHandler({
    GET: async (req) => crudRoutes.item!.handleRequest(req),
    PATCH: async (req) => {
      if (req.staff?.role !== 'admin') throw ApiError.forbidden()
      return crudRoutes.item!.handleRequest(req)
    },
  }),
  namedItems: {
    'sheet-sync': new ApiHandler({ POST: async () => ok(await sheetSync.run()) }),
  },
  collection: new ApiHandler({
    GET: async (req) => {
      const { items, pagination } = await customerService.list(req.query)
      return okPaged(items, pagination)
    },
    POST: async (req) => created(await customerRegistrationService.create(bodyWithSessionActor(req, 'updatedBy'))),
  }),
}
