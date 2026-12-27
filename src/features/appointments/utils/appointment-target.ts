import type { AppointmentListDto } from '@/data/appointments/appointment.service'

type AppointmentLinks = Pick<AppointmentListDto, 'customerId' | 'deliveryOrderIds'>
type Can = (method: 'GET', path: string) => boolean

export function appointmentTarget({ customerId, deliveryOrderIds }: AppointmentLinks, can: Can) {
  const [orderId] = deliveryOrderIds
  if (deliveryOrderIds.length === 1 && can('GET', `/work-orders/${orderId}`)) {
    return { name: 'order-detail', params: { orderId } }
  }
  return can('GET', `/customers/${customerId}`)
    ? { name: 'customer-detail', params: { customerId } }
    : null
}
