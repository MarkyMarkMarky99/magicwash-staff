import { z } from 'zod'
import {
  orderIntakeApproveSchema, orderIntakeCreateSchema, orderIntakeEmptyBodySchema,
  orderIntakeGarmentSchema, orderIntakeIdSchema, type orderIntakeApproveResponseSchema,
} from '../../../contracts/order-intakes/order-intake-api.schema.js'
import { isProjectFirebaseStorageUrl } from '../../../shared/utils/firebase-storage-url.js'
import { normalizeGarmentTagId } from '../../../shared/utils/garment-tag-id.js'
import type { itemsRowSchema } from '../../sheets/Items/Items.db-contract.js'
import type { laundryPhotosRowSchema } from '../../sheets/LaundryPhotos/LaundryPhotos.db-contract.js'
import type { orderFormRowSchema } from '../../sheets/OrderForm/OrderForm.db-contract.js'
import type { orderItemFormsRowSchema } from '../../sheets/OrderItemForms/OrderItemForms.db-contract.js'
import type { orderImagesRowSchema } from '../../sheets/OrderImages/OrderImages.db-contract.js'
import type { SheetRepositoryContract, SheetBatchUpdateContract } from '../../shared/repositories/sheet-repository.contract.js'
import { ApiError } from '../../shared/http/api-error.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import { formatBangkokTimestamp } from '../../shared/utils/bangkok-timestamp.js'
import { createOrderId, toOrderHeaderRow, toOrderItemRow, type WorkOrderService } from '../work-orders/work-order.service.js'
import { createOrderItemId } from '../order-items/order-item.module.js'
import { createLaundryPhotoId } from '../laundry-photos/laundry-photo.module.js'

type PhotoRow = z.infer<typeof laundryPhotosRowSchema>
type OrderRow = z.infer<typeof orderFormRowSchema>
type LineRow = z.infer<typeof orderItemFormsRowSchema>
type ApproveResult = z.infer<typeof orderIntakeApproveResponseSchema>

export interface OrderIntakeDependencies {
  items: Pick<SheetRepositoryContract<z.infer<typeof itemsRowSchema>>, 'read'>
  orders: Pick<SheetRepositoryContract<OrderRow>, 'append' | 'update'> & {
    find(id: string): Promise<Partial<OrderRow> | undefined>
  }
  photos: Pick<SheetRepositoryContract<PhotoRow>, 'append' | 'update'> & SheetBatchUpdateContract<PhotoRow> & {
    list(orderId: string): Promise<Partial<PhotoRow>[]>
  }
  lines: Pick<SheetRepositoryContract<LineRow>, 'batchAppend'> & {
    list(orderId: string): Promise<Partial<LineRow>[]>
  }
  images: Pick<SheetRepositoryContract<z.infer<typeof orderImagesRowSchema>>, 'batchAppend'>
  updateStatus: WorkOrderService['update']
  projectId: () => string
  now: () => Date
}

export class OrderIntakeService {
  private readonly writingOrders = new Set<string>()

  constructor(private readonly dependencies: OrderIntakeDependencies) {}

  async create(payload: unknown, actor: unknown) {
    const data = parseOrThrow(orderIntakeCreateSchema, payload)
    const staffId = parseOrThrow(orderIntakeIdSchema, actor)
    this.requireStorageUrl(data.garment.imageUrl)
    const orderId = createOrderId()
    const photoId = createLaundryPhotoId()
    const header = toOrderHeaderRow({
      ...data, createdBy: staffId, quantity: null, orderName: data.orderName ?? null,
      note: data.note ?? null, orderDescription: null, items: [],
    }, orderId)
    try {
      await this.dependencies.orders.append(header)
    } catch (error) {
      const order = await this.dependencies.orders.find(orderId).catch(() => undefined)
      if (!order) throw error
    }
    try {
      await this.appendPhoto(orderId, photoId, data.garment, staffId)
    } catch {
      throw ApiError.internal('The order was started, but its first photo could not be confirmed.', { orderId })
    }
    return { orderId, photoId }
  }

  async addGarment(id: unknown, payload: unknown, actor: unknown) {
    const orderId = parseOrThrow(orderIntakeIdSchema, id)
    const garment = parseOrThrow(orderIntakeGarmentSchema, payload)
    const staffId = parseOrThrow(orderIntakeIdSchema, actor)
    this.requireStorageUrl(garment.imageUrl)
    return this.writePending(orderId, async () => {
      const photos = await this.livePhotos(orderId)
      if (photos.some(photo => normalizeGarmentTagId(photo.item_id) === garment.tag)) {
        throw ApiError.conflict(`Tag ${garment.tag} is already on this order`)
      }
      const photoId = createLaundryPhotoId()
      await this.appendPhoto(orderId, photoId, garment, staffId)
      return { photoId }
    })
  }

  async removeGarment(id: unknown, photo: unknown, actor: unknown) {
    const orderId = parseOrThrow(orderIntakeIdSchema, id)
    const photoId = parseOrThrow(orderIntakeIdSchema, photo)
    const staffId = parseOrThrow(orderIntakeIdSchema, actor)
    return this.writePending(orderId, async () => {
      const row = (await this.dependencies.photos.list(orderId)).find(photo => photo.id === photoId)
      if (!row) throw ApiError.notFound('Photo not found on this order')
      if (!row.deleted_at) {
        await this.dependencies.photos.update(photoId, {
          deleted_at: formatBangkokTimestamp(this.dependencies.now()), deleted_by: staffId, updated_by: staffId,
        })
      }
      return { photoId }
    })
  }

  async approve(id: unknown, payload: unknown, actor: unknown): Promise<ApproveResult> {
    const orderId = parseOrThrow(orderIntakeIdSchema, id)
    const data = parseOrThrow(orderIntakeApproveSchema, payload)
    const staffId = parseOrThrow(orderIntakeIdSchema, actor)
    for (const image of data.images) this.requireStorageUrl(image.imageUrl)

    return this.writePending(orderId, async order => {
      const deps = this.dependencies
      const [photos, catalog, existingLines] = await Promise.all([
        this.livePhotos(orderId),
        deps.items.read({ where: { active: true } }),
        deps.lines.list(orderId),
      ])
      const photosByTag = new Map(photos.map(photo => [normalizeGarmentTagId(photo.item_id), photo]))
      const tags = data.items.flatMap(item => item.tags)
      if (tags.length === 0 || tags.length !== photos.length || photosByTag.size !== photos.length
        || new Set(tags).size !== tags.length || tags.some(tag => !photosByTag.has(tag))) {
        throw ApiError.badRequest('Every live photo tag must appear exactly once across the order items')
      }
      if (data.items.some(item => item.tags.length === 0)) throw ApiError.badRequest('Every item needs at least one garment')
      const names = new Map(catalog.filter(item => item.active === true).map(item => [item.id, item.display_name_th]))
      const unavailable = data.items.filter(item => !names.has(item.itemId)).map(item => item.itemId)
      if (unavailable.length > 0) throw ApiError.badRequest(`Unknown or inactive items: ${unavailable.join(', ')}`)
      if (existingLines.length > 0) {
        throw ApiError.conflict('This order already has item lines. Open order detail to finish it.')
      }
      if (photos.some(photo => !photo.id)) throw ApiError.internal('A live garment photo has no ID')
      const customerId = order.customer_id
      if (!customerId) throw ApiError.badRequest('The order needs a customer')
      const orderName = data.orderName === undefined ? order.order_name ?? null : data.orderName
      const lines = data.items.map(item => ({
        ...toOrderItemRow({
          itemId: item.itemId, quantity: item.tags.length, price: null,
          description: names.get(item.itemId) ?? null, specialInstructions: null,
        }, orderId, { serviceType: data.serviceType, createdBy: staffId }),
        id: createOrderItemId(),
      }))
      const failed: string[] = []
      const pending = (...stages: string[]): ApproveResult => ({
        orderId, status: 'PENDING', ticketsCreated: 0, failed: [...failed, ...stages],
      })
      try {
        await deps.orders.update(orderId, {
          received_date: data.receivedDate, due_date: data.dueDate, service_type: data.serviceType,
          note: data.note ?? null, quantity: tags.length, updated_by: staffId,
          ...(data.orderName !== undefined ? { order_name: data.orderName } : {}),
        })
      } catch { return pending('OrderForm') }
      let savedLines: LineRow[]
      let savedPhotos: PhotoRow[]
      try { savedLines = await deps.lines.batchAppend(lines) } catch { return pending('OrderItemForms', 'LaundryPhotos') }
      try {
        savedPhotos = await deps.photos.updateMany(data.items.flatMap((item, index) => item.tags.map(tag => ({
          keyValue: photosByTag.get(tag)!.id!,
          patch: { orderitem_id: lines[index]!.id, updated_by: staffId },
        }))))
      } catch { return pending('LaundryPhotos') }
      if (data.images.length > 0) {
        try {
          await deps.images.batchAppend(data.images.map(image => ({
            id: createOrderItemId(), customer_id: customerId, delivery_id: null, order_id: orderId,
            image_type: image.imageType, image_path: image.imageUrl, notes: null, quantity: null, created_by: staffId,
          })))
        } catch { failed.push('OrderImages') }
      }
      try {
        const { ticketProvisioning } = await deps.updateStatus(orderId, { status: 'APPROVED', updatedBy: staffId }, {
          approvalRows: {
            orderName, lines: savedLines,
            photos: savedPhotos.map(photo => ({ ...photo, item_id: normalizeGarmentTagId(photo.item_id) })),
          },
        })
        if (ticketProvisioning.failure || ticketProvisioning.skippedGarments.length > 0) failed.push('JobTickets')
        if (ticketProvisioning.scoreFailed > 0) failed.push('WorkTransactions')
        return { orderId, status: 'APPROVED', ticketsCreated: ticketProvisioning.ticketsCreated, failed }
      } catch {
        const saved = await deps.orders.find(orderId).catch(() => undefined)
        return saved?.status === 'APPROVED'
          ? { orderId, status: 'APPROVED', ticketsCreated: 0, failed: [...failed, 'JobTickets'] }
          : pending('OrderForm status')
      }
    })
  }

  async cancel(id: unknown, payload: unknown, actor: unknown) {
    const orderId = parseOrThrow(orderIntakeIdSchema, id)
    parseOrThrow(orderIntakeEmptyBodySchema, payload)
    const staffId = parseOrThrow(orderIntakeIdSchema, actor)
    return this.writePending(orderId, async () => {
      await this.dependencies.orders.update(orderId, { status: 'CANCELLED', updated_by: staffId })
      return { orderId, status: 'CANCELLED' as const }
    })
  }

  private async writePending<T>(orderId: string, write: (order: Partial<OrderRow>) => Promise<T>): Promise<T> {
    if (this.writingOrders.has(orderId)) throw ApiError.conflict('Another intake write is in progress for this order')
    this.writingOrders.add(orderId)
    try {
      const order = await this.dependencies.orders.find(orderId)
      if (!order) throw ApiError.notFound('Order not found')
      if (order.status !== 'PENDING') throw ApiError.conflict('Order is no longer pending')
      return await write(order)
    } finally {
      this.writingOrders.delete(orderId)
    }
  }

  private async livePhotos(orderId: string) {
    return (await this.dependencies.photos.list(orderId)).filter(photo => !photo.deleted_at)
  }

  private async appendPhoto(orderId: string, photoId: string, garment: z.infer<typeof orderIntakeGarmentSchema>, staffId: string) {
    try {
      await this.dependencies.photos.append({
        id: photoId, order_id: orderId, orderitem_id: null, item_id: garment.tag,
        image_url: garment.imageUrl, created_by: staffId,
      })
    } catch (error) {
      const photos = await this.livePhotos(orderId).catch(() => [])
      if (!photos.some(photo => photo.id === photoId)) throw error
    }
  }

  private requireStorageUrl(imageUrl: string): void {
    if (!isProjectFirebaseStorageUrl(imageUrl, this.dependencies.projectId())) {
      throw ApiError.badRequest('Image URL must use this project’s Firebase Storage bucket')
    }
  }
}
