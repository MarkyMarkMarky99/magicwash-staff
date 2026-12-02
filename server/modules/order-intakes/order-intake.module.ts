import { getItemsRepository } from '../../sheets/Items/Items.repository.js'
import { getLaundryPhotosRepository } from '../../sheets/LaundryPhotos/LaundryPhotos.repository.js'
import { getOrderFormRepository } from '../../sheets/OrderForm/OrderForm.repository.js'
import { getOrderItemFormsRepository } from '../../sheets/OrderItemForms/OrderItemForms.repository.js'
import { getOrderImagesRepository } from '../../sheets/OrderImages/OrderImages.repository.js'
import { ApiHandler } from '../../shared/http/api-handler.js'
import type { GatewayModuleRoutes } from '../../shared/http/gateway.types.js'
import { created, ok } from '../../shared/http/response.js'
import { requireStaffId } from '../../shared/http/session-actor.js'
import { withStockTakeFreezeGuard } from '../../shared/services/stock-take-freeze.js'
import { workOrderService } from '../work-orders/work-order.module.js'
import { OrderIntakeService } from './order-intake.service.js'

export const orderIntakeService = new OrderIntakeService({
  items: { read: query => getItemsRepository().read(query) },
  orders: {
    find: async id => (await getOrderFormRepository().readFresh()).find(row => row.id === id),
    append: row => getOrderFormRepository().append(row),
    update: (id, patch) => getOrderFormRepository().update(id, patch),
  },
  photos: {
    list: async id => (await getLaundryPhotosRepository().readFresh()).filter(row => row.order_id === id),
    // USER_ENTERED must preserve base62 tags that Sheets would parse as numbers or scientific notation.
    append: row => getLaundryPhotosRepository().append({ ...row, item_id: `'${row.item_id}` }),
    update: (id, patch) => getLaundryPhotosRepository().update(id, patch),
    updateMany: rows => getLaundryPhotosRepository().updateMany(rows),
  },
  lines: {
    list: async id => (await getOrderItemFormsRepository().readFresh()).filter(row => row.order_id === id),
    batchAppend: rows => getOrderItemFormsRepository().batchAppend(rows),
  },
  images: { batchAppend: rows => getOrderImagesRepository().batchAppend(rows) },
  updateStatus: (id, payload, options) => workOrderService.update(id, payload, options),
  projectId: () => process.env.FIREBASE_PROJECT_ID?.trim() || '',
  now: () => new Date(),
})

type IntakeActions = Pick<OrderIntakeService, 'create' | 'addGarment' | 'removeGarment' | 'approve' | 'cancel'>

export function createOrderIntakeRoutes(
  service: IntakeActions = orderIntakeService,
  guard = withStockTakeFreezeGuard,
): GatewayModuleRoutes {
  return {
    collection: new ApiHandler({
      POST: async req => {
        const actor = requireStaffId(req)
        return created(await guard(() => service.create(req.body, actor)))
      },
    }),
    itemActions: {
      garments: {
        collection: new ApiHandler({
          POST: async req => {
            const actor = requireStaffId(req)
            return created(await guard(() => service.addGarment(req.params.id, req.body, actor)))
          },
        }),
        item: new ApiHandler({
          DELETE: async req => {
            const actor = requireStaffId(req)
            return ok(await guard(() => service.removeGarment(req.params.id, req.params.actionId, actor)))
          },
        }),
      },
      approve: {
        collection: new ApiHandler({
          POST: async req => {
            const actor = requireStaffId(req)
            return ok(await guard(() => service.approve(req.params.id, req.body, actor)))
          },
        }),
      },
      cancel: {
        collection: new ApiHandler({
          POST: async req => {
            const actor = requireStaffId(req)
            return ok(await guard(() => service.cancel(req.params.id, req.body, actor)))
          },
        }),
      },
    },
  }
}

export const orderIntakeRoutes = createOrderIntakeRoutes()
