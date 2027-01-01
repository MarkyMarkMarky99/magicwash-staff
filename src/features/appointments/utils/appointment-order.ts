import type { AppointmentListDto } from '@/data/appointments/appointment.service'

export interface AppointmentMove {
  appointmentId: string
  timeSlot: AppointmentListDto['timeSlot']
  orderedIds: string[]
}

const FINISHED_STATUSES: readonly AppointmentListDto['status'][] = ['COMPLETED', 'CANCELLED', 'NO_SHOW']

export function isLiftableStatus(status: AppointmentListDto['status']): boolean {
  return !FINISHED_STATUSES.includes(status)
}

export function applyAppointmentMove<T extends Pick<AppointmentListDto, 'appointmentId' | 'timeSlot'>>(
  items: readonly T[],
  move: AppointmentMove,
): T[] {
  const moved = items.map((item) => item.appointmentId === move.appointmentId ? { ...item, timeSlot: move.timeSlot } : item)
  const byId = new Map(moved.map((item) => [item.appointmentId, item]))
  const ordered = move.orderedIds.flatMap((id) => byId.get(id) ?? [])
  const orderedSet = new Set(ordered.map((item) => item.appointmentId))
  let next = 0
  return moved.map((item) => orderedSet.has(item.appointmentId) ? ordered[next++]! : item)
}

export function isSameOrder(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index])
}
