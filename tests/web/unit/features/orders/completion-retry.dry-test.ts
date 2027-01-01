import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createPinia, setActivePinia } from 'pinia'
import ts from 'typescript'
import { computed, ref } from 'vue'
import { z } from 'zod'
import { appointmentCompletionFailure } from '@/data/appointments/appointment.service'
import { useAppointmentStore } from '@/data/appointments/appointment.store'
import { useJobTicketStore } from '@/data/job-tickets/job-ticket.store'
import { useWorkOrderStore } from '@/data/work-orders/work-order.store'
import { API_ERROR_CODES } from '@contracts/shared/api.schema'
import { ApiError } from '@/shared/api/api-client'

function component(path: string, dependencies: Record<string, unknown>, result: string) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  const script = source.match(/<script setup lang="ts">([\s\S]+?)<\/script>/)?.[1]
  assert.ok(script)
  assert.match(source, /@click="finishClosing"/)
  const { outputText } = ts.transpileModule(script.replace(/^import .*\r?\n/gm, ''), {
    compilerOptions: { target: ts.ScriptTarget.ESNext },
  })
  return new Function(...Object.keys(dependencies), outputText + '\nreturn ' + result)(...Object.values(dependencies))
}

const appointment = {
  appointmentId: 'A1', appointmentType: 'DELIVERY', status: 'IN_TRANSIT',
  customerId: 'C1', appointmentDate: '2026-12-08', timeSlot: '10:00-12:00', deliveryOrderIds: ['O1'],
}
const patches: [string, unknown][] = []
let appointmentFailures = 2
let ticketFailures = 1
let openTicket = true
const success = (data: unknown) => Response.json({
  success: true, data, meta: { pagination: { page: 1, perPage: 1 } },
})
const failure = (message: string, details: unknown) => Response.json({
  success: false, error: { code: API_ERROR_CODES.INTERNAL_ERROR, message, details },
}, { status: 500 })
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input), 'http://test.invalid')
  if (init?.method === 'PATCH') {
    const { updatedBy, ...body } = JSON.parse(String(init.body))
    assert.ok(updatedBy)
    patches.push([url.pathname, body])
    if (url.pathname === '/api/appointments/A1') {
      return appointmentFailures-- > 0
        ? failure('Order closing is incomplete', { appointmentId: 'A1', failedOrderIds: ['O1'] })
        : success({ ...appointment, status: 'COMPLETED' })
    }
    assert.equal(url.pathname, '/api/work-orders/O1')
    return ticketFailures-- > 0
      ? failure('Ticket closing is incomplete', { orderId: 'O1', failedTicketIds: ['T1'] })
      : success({ orderId: 'O1', status: 'COMPLETED' })
  }
  if (url.pathname === '/api/appointments') return success([appointment])
  assert.equal(url.pathname, '/api/job-tickets')
  assert.equal(url.searchParams.get('orderId'), 'O1')
  assert.equal(url.searchParams.get('perPage'), '1')
  return success(openTicket && url.searchParams.get('status') === 'In Progress' ? [{ id: 'T1' }] : [])
}

setActivePinia(createPinia())
const appointments = useAppointmentStore()
await appointments.loadDate(appointment.appointmentDate)
const canEdit = ref(true)
const card = component('../../../../../src/features/appointments/components/AppointmentCard.vue', {
  defineProps: () => ({ get appointment() { return appointments.dailyItems[0] }, onStatusUpdate: appointments.updateStatus }),
  withDefaults: (props: unknown) => props,
  defineEmits: () => () => {}, defineExpose: () => {},
  useCan: () => () => canEdit.value,
  appointmentCompletionFailure, computed, ref,
}, '{ canFinishClosing, advanceStatus, finishClosing, toast }')
assert.equal(card.canFinishClosing.value, false)
await card.advanceStatus()
assert.equal(appointments.dailyItems[0]?.status, 'COMPLETED')
assert.equal(card.canFinishClosing.value, true)
assert.match(card.toast.value.message, /O1/)
canEdit.value = false
assert.equal(card.canFinishClosing.value, false)
await card.finishClosing()
assert.equal(patches.length, 1)
canEdit.value = true
await card.finishClosing()
assert.equal(card.canFinishClosing.value, true)
await card.finishClosing()
assert.equal(card.canFinishClosing.value, false)
assert.deepEqual(patches, Array.from({ length: 3 }, () => ['/api/appointments/A1', { status: 'COMPLETED' }]))

const order = component('../../../../../src/features/orders/components/OrderFinishClosing.vue', {
  defineProps: () => ({ orderId: 'O1' }), onMounted: () => {},
  useJobTicketStore, useWorkOrderStore, ref, z, ApiError,
}, '{ hasOpenTickets, checkTickets, finishClosing, error, closed }')
openTicket = false
await order.checkTickets()
assert.equal(order.hasOpenTickets.value, false)
openTicket = true
await order.checkTickets()
assert.equal(order.hasOpenTickets.value, true)
await order.finishClosing()
assert.match(order.error.value, /T1/)
assert.equal(order.hasOpenTickets.value, true)
await order.finishClosing()
assert.equal(order.closed.value, true)
assert.equal(order.hasOpenTickets.value, false)
assert.deepEqual(patches.slice(3), Array.from({ length: 2 }, () => ['/api/work-orders/O1', { status: 'COMPLETED' }]))
console.log('Appointment and work-order completion retries passed')
