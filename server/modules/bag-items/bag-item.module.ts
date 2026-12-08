import type { z } from 'zod'
import { bagItemApiContract } from '../../../contracts/bag-items/bag-item-api.schema.js'
import type { bagItemsRowSchema } from '../../sheets/BagItems/BagItems.db-contract.js'
import { getBagItemsRepository } from '../../sheets/BagItems/BagItems.repository.js'
import { getJobTicketsRepository } from '../../sheets/JobTickets/JobTickets.repository.js'
import { getOrderImagesRepository } from '../../sheets/OrderImages/OrderImages.repository.js'
import { ApiError } from '../../shared/http/api-error.js'
import { requireStaffDepartment } from '../../shared/http/session-actor.js'
import { createCrudRoutes } from '../../shared/http/crud-routes.js'
import { withStockTakeFreezeGuard } from '../../shared/services/stock-take-freeze.js'
import type { ApiRowFromFieldMap } from '../../shared/repositories/base.repository.js'
import type { SheetRepositoryContract } from '../../shared/repositories/sheet-repository.contract.js'
import { BaseCrudService } from '../../shared/services/base-crud.service.js'
import { generateShortId } from '../../shared/utils/id.js'

type BagItemsDbRow = z.infer<typeof bagItemsRowSchema>

export const bagItemFieldMap = {
  id: 'bagItemId',
  bag_id: 'bagId',
  order_id: 'orderId',
  laundry_item_id: 'laundryItemId',
  created_at: 'createdAt',
  created_by: 'createdBy',
} as const satisfies Record<keyof BagItemsDbRow & string, string>

type BagItemApiRow = ApiRowFromFieldMap<BagItemsDbRow, typeof bagItemFieldMap>
type BagItemListQuery = z.infer<typeof bagItemApiContract.query.list>
type BagItemCreate = z.infer<typeof bagItemApiContract.request.create>
type BagItemResponse = z.infer<typeof bagItemApiContract.response.list>

export function createBagItemService(
  getRepository: () => Pick<SheetRepositoryContract<BagItemsDbRow>, 'read' | 'append' | 'update'> = getBagItemsRepository,
  getImages: () => Pick<ReturnType<typeof getOrderImagesRepository>, 'read'> = getOrderImagesRepository,
  getTickets: () => Pick<ReturnType<typeof getJobTicketsRepository>, 'read'> = getJobTicketsRepository,
) {
  const repository: Pick<SheetRepositoryContract<BagItemsDbRow>, 'read' | 'append' | 'update'> = {
    read: (query) => getRepository().read(query),
    append: async (row) => {
      const source = getRepository()
      const [images, tickets, garmentItems, bagItems] = await Promise.all([
        getImages().read({ where: { id: row.bag_id } }),
        getTickets().read({ where: { order_id: row.order_id, laundry_item_id: row.laundry_item_id } }),
        source.read({ where: { order_id: row.order_id, laundry_item_id: row.laundry_item_id } }),
        source.read({ where: { bag_id: row.bag_id } }),
      ])
      const [bag] = images
      if (images.length !== 1 || !bag || String(bag.order_id) !== row.order_id
        || !['PACK', 'WEIGHT', 'BAG'].includes(bag.image_type ?? '')) {
        throw ApiError.validation('Bag must reference a bag image for this order.')
      }
      if (!tickets.some(ticket => !ticket.deleted_at && ticket.scope === 'ITEM' && ticket.department === 'Packaging'
        && String(ticket.order_id) === row.order_id && ticket.laundry_item_id === row.laundry_item_id)) {
        throw ApiError.validation('Garment has no Packaging ticket in this order.')
      }
      if (bagItems.some(item => item.order_id !== row.order_id)) {
        throw ApiError.conflict('Bag is already assigned to another order.')
      }
      if (garmentItems.some(item => item.bag_id !== row.bag_id || item.order_id !== row.order_id)) {
        throw ApiError.conflict('Garment is already in another bag.')
      }
      const [existing] = garmentItems
      if (existing !== undefined) return existing as BagItemsDbRow
      return source.append({ ...row, id: generateShortId() })
    },
    update: (keyValue, patch) => getRepository().update(keyValue, patch),
  }

  return new BaseCrudService<
    BagItemApiRow, BagItemListQuery, BagItemCreate, never,
    BagItemResponse, never, BagItemResponse, never,
    BagItemsDbRow, typeof bagItemFieldMap
  >({
    repository,
    api: bagItemApiContract,
    searchFields: ['bagItemId', 'bagId', 'orderId', 'laundryItemId'],
    fieldMap: bagItemFieldMap,
  })
}

export const bagItemService = createBagItemService()
export const bagItemRoutes = createCrudRoutes(bagItemService, bagItemApiContract, { create: ['createdBy'] }, {
  create: (write, req) => {
    requireStaffDepartment(req.staff, 'Packaging')
    return withStockTakeFreezeGuard(write)
  },
})
