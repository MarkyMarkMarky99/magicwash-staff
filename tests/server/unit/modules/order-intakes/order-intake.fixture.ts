import { OrderIntakeService, type OrderIntakeDependencies } from '../../../../../server/modules/order-intakes/order-intake.service.js'

export const header = { receivedDate: '2026-12-02', dueDate: '2026-12-04', serviceType: 'WSIR', note: 'At the counter' }
export const imageUrl = 'https://firebasestorage.googleapis.com/v0/b/example.firebasestorage.app/o/photo.jpg?alt=media'
export const garment = { tag: '00001234', imageUrl }
export const another = { tag: 'aBcD1234', imageUrl }
export const createBody = { ...header, customerId: 'customer-1', garment }
export const approveBody = {
  ...header, orderName: 'Walk-in',
  items: [{ itemId: 'shirt', tags: [garment.tag, another.tag] }],
  images: [{ imageType: 'DOCUMENT', imageUrl }, { imageType: 'BELONGING', imageUrl }],
}

type Order = NonNullable<Awaited<ReturnType<OrderIntakeDependencies['orders']['find']>>>
type Photo = Awaited<ReturnType<OrderIntakeDependencies['photos']['list']>>[number]
type Line = Parameters<OrderIntakeDependencies['lines']['batchAppend']>[0][number]
type Image = Parameters<OrderIntakeDependencies['images']['batchAppend']>[0][number]

export function intakeFixture(failure?: string) {
  const writes: string[] = []
  const orders: Order[] = []
  const photos: Photo[] = []
  const lines: Line[] = []
  const images: Image[] = []
  const record = (stage: string) => {
    writes.push(stage)
    if (failure === stage) throw new Error('Write unavailable')
  }
  const deps: OrderIntakeDependencies = {
    projectId: () => 'example',
    now: () => new Date('2026-12-02T02:03:04Z'),
    items: { async read() {
      return [{ id: 'shirt', active: true, display_name_th: 'Shirt' }, { id: 'inactive', active: false }]
    } },
    orders: {
      async find(id) { return orders.find(order => order.id === id) },
      async append(row) {
        record('start')
        orders.push(row)
        return row as Awaited<ReturnType<OrderIntakeDependencies['orders']['append']>>
      },
      async update(id, patch) {
        record('header')
        const row = Object.assign(orders.find(order => order.id === id)!, patch)
        return row as Awaited<ReturnType<OrderIntakeDependencies['orders']['update']>>
      },
    },
    photos: {
      async list(id) { return photos.filter(photo => photo.order_id === id) },
      async append(row) {
        record('photo')
        photos.push(row)
        return row as Awaited<ReturnType<OrderIntakeDependencies['photos']['append']>>
      },
      async update(id, patch) {
        record('remove')
        const row = Object.assign(photos.find(photo => photo.id === id)!, patch)
        return row as Awaited<ReturnType<OrderIntakeDependencies['photos']['update']>>
      },
      async updateMany(updates) {
        record('link')
        const rows = updates.map(({ keyValue, patch }) => Object.assign(photos.find(photo => photo.id === keyValue)!, patch))
        return rows as Awaited<ReturnType<OrderIntakeDependencies['photos']['updateMany']>>
      },
    },
    lines: {
      async list(id) { return lines.filter(line => line.order_id === id) },
      async batchAppend(rows) {
        record('lines')
        lines.push(...rows)
        return rows as Awaited<ReturnType<OrderIntakeDependencies['lines']['batchAppend']>>
      },
    },
    images: { async batchAppend(rows) {
      record('images')
      images.push(...rows)
      return rows as Awaited<ReturnType<OrderIntakeDependencies['images']['batchAppend']>>
    } },
    async updateStatus(id, body, options) {
      record('approve')
      statusCalls.push({ id, body, options })
      Object.assign(orders.find(order => order.id === id)!, { status: 'APPROVED' })
      if (failure === 'read after status') throw new Error('Read unavailable')
      return {
        orderId: id, status: 'APPROVED', customerId: 'customer-1', orderNumber: null, invoiceNumber: null,
        receivedDate: null, dueDate: null, serviceType: null, quantity: null, note: null,
        ticketProvisioning: {
          failure: failure === 'tickets' ? { certainty: 'unknown' } : null, skippedGarments: [],
          ticketsCreated: failure === 'tickets' ? 0 : 4, scoreFailed: failure === 'scores' ? 1 : 0,
        },
      }
    },
  }
  const statusCalls: { id: string, body: unknown, options: Parameters<typeof deps.updateStatus>[2] }[] = []
  const service = new OrderIntakeService(deps)
  return { service, deps, orders, photos, lines, images, writes, statusCalls }
}
