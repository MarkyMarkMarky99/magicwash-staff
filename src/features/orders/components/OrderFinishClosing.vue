<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { z } from 'zod'
import InlineNotice from '@/shared/components/InlineNotice.vue'
import { ApiError } from '@/shared/api/api-client'
import { useJobTicketStore } from '@/data/job-tickets/job-ticket.store'
import { useWorkOrderStore } from '@/data/work-orders/work-order.store'

const props = defineProps<{ orderId: string }>()
const workOrders = useWorkOrderStore()
const jobTickets = useJobTicketStore()
const hasOpenTickets = ref(false)
const closing = ref(false)
const error = ref<string | null>(null)
const closed = ref(false)
const failedTicketsSchema = z.object({ failedTicketIds: z.array(z.string()) })

async function checkTickets() {
  try {
    hasOpenTickets.value = await jobTickets.hasOpenTickets(props.orderId)
  } catch {
    error.value = 'Unable to check whether this order still has open tickets'
  }
}
onMounted(checkTickets)

async function finishClosing() {
  if (!hasOpenTickets.value || closing.value) return
  closing.value = true
  error.value = null
  try {
    await workOrders.update(props.orderId, { status: 'COMPLETED' })
    hasOpenTickets.value = false
    closed.value = true
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : 'Unable to close tickets'
    const details = failedTicketsSchema.safeParse(reason instanceof ApiError ? reason.details : undefined)
    error.value = details.success && details.data.failedTicketIds.length
      ? message + '. Tickets: ' + details.data.failedTicketIds.join(', ')
      : message
  } finally {
    closing.value = false
  }
}
</script>

<template>
  <InlineNotice v-if="closed" tone="success">All tickets closed</InlineNotice>
  <div v-else-if="hasOpenTickets || error" class="space-y-2">
    <InlineNotice v-if="error" tone="error">{{ error }}</InlineNotice>
    <button
      v-if="hasOpenTickets"
      type="button"
      class="min-h-11 rounded-full bg-primary px-4 text-sm font-bold text-on-primary disabled:opacity-50"
      :disabled="closing"
      @click="finishClosing"
    >
      {{ closing ? 'Closing…' : 'Finish closing' }}
    </button>
  </div>
</template>
