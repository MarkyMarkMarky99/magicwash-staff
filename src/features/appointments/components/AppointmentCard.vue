<script setup lang="ts">
import { computed, ref } from 'vue'
import BaseSwipeCard from '@/shared/components/BaseSwipeCard.vue'
import BaseRowCard from '@/shared/components/BaseRowCard.vue'
import BaseBadge from '@/shared/components/BaseBadge.vue'
import CardLeadingIcon from '@/shared/components/CardLeadingIcon.vue'
import { formatSheetDate } from '@/shared/utils/sheet-date'
import { formatCustomerLabel } from '@/shared/utils/customer-label'
import { appointmentCompletionFailure, type AppointmentListDto } from '@/data/appointments/appointment.service'
import { useCan } from '@/data/auth/use-can'

type AppointmentStatus = AppointmentListDto['status']
type AppointmentVehicle = NonNullable<AppointmentListDto['vehicle']>
import type { BadgeTone } from '@/shared/components/BaseBadge.vue'

const statusConfig: Record<AppointmentStatus, { icon: string; label: string; tone: BadgeTone }> = {
  PENDING: { icon: 'schedule', label: 'Pending', tone: 'neutral' },
  CONFIRMED: { icon: 'event_available', label: 'Confirmed', tone: 'accent' },
  IN_TRANSIT: { icon: 'local_shipping', label: 'En Route', tone: 'warning' },
  COMPLETED: { icon: 'task_alt', label: 'Completed', tone: 'success' },
  CANCELLED: { icon: 'cancel', label: 'Cancelled', tone: 'danger' },
  NO_SHOW: { icon: 'person_off', label: 'No Show', tone: 'danger' },
}

const vehicleConfig: Record<AppointmentVehicle, { icon: string; label: string }> = {
  VAN: { icon: 'local_shipping', label: 'รถกระบะตู้ทึบ' },
  MOTORCYCLE: { icon: 'two_wheeler', label: 'มอเตอร์ไซค์' },
}

const nextStatus: Partial<Record<AppointmentStatus, AppointmentStatus>> = {
  PENDING: 'CONFIRMED',
  CONFIRMED: 'IN_TRANSIT',
  IN_TRANSIT: 'COMPLETED',
}

const actionLabels: Partial<Record<AppointmentStatus, { icon: string; label: string }>> = {
  CONFIRMED: { icon: 'thumb_up', label: 'Confirm' },
  IN_TRANSIT: { icon: 'local_shipping', label: 'En Route' },
  COMPLETED: { icon: 'check_circle', label: 'Complete' },
}

const props = withDefaults(defineProps<{
  appointment: AppointmentListDto
  variant?: 'daily' | 'pending'
  onStatusUpdate: (appointmentId: string, status: AppointmentStatus) => Promise<unknown>
}>(), {
  variant: 'daily',
})

const emit = defineEmits<{
  reschedule: [appointmentId: string]
  open: [appointment: AppointmentListDto]
}>()

const can = useCan()
const canEdit = computed(() => can('PATCH', `/appointments/${props.appointment.appointmentId}`))
const baseCard = ref<InstanceType<typeof BaseSwipeCard> | null>(null)
const updating = ref(false)
const toast = ref<{ ok: boolean; message: string } | null>(null)

const closingFinished = ref(false)
const canFinishClosing = computed(() => canEdit.value && !closingFinished.value
  && props.appointment.status === 'COMPLETED'
  && props.appointment.appointmentType !== 'PICKUP'
  && props.appointment.deliveryOrderIds.length > 0)

const config = computed(() => statusConfig[props.appointment.status])
const next = computed(() => canEdit.value ? nextStatus[props.appointment.status] : undefined)
const action = computed(() => next.value ? actionLabels[next.value] : null)
const canReschedule = computed(() => canEdit.value && !['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(props.appointment.status))
const formattedDate = computed(() => formatSheetDate(props.appointment.appointmentDate))
const customerLabel = computed(() => formatCustomerLabel(props.appointment.customerName || props.appointment.customerId, props.appointment.customerCode))
const vehicle = computed(() => props.appointment.vehicle ? vehicleConfig[props.appointment.vehicle] : null)


defineExpose({ cancelGesture: () => baseCard.value?.cancelGesture() })

async function advanceStatus() {
  await saveStatus(next.value)
}

async function finishClosing() {
  if (canFinishClosing.value) await saveStatus('COMPLETED')
}

async function saveStatus(status: AppointmentStatus | undefined) {
  if (updating.value || !canEdit.value) return
  if (!status) {
    baseCard.value?.snapCard('none')
    return
  }

  updating.value = true
  toast.value = null
  try {
    await props.onStatusUpdate(props.appointment.appointmentId, status)
    if (status === 'COMPLETED') closingFinished.value = true
    baseCard.value?.snapCard('none')
  } catch (reason) {
    baseCard.value?.snapCard('none')
    const failedOrders = appointmentCompletionFailure(reason, props.appointment.appointmentId)
    const message = reason instanceof Error ? reason.message : 'Unable to update appointment'
    toast.value = { ok: false, message: failedOrders.length ? message + '. Orders: ' + failedOrders.join(', ') : message }
  } finally {
    updating.value = false
  }
}

function callCustomer() {
  if (props.appointment.phone) window.location.href = `tel:${props.appointment.phone}`
}

function openMaps() {
  const destination = props.appointment.location || props.appointment.address
  if (!destination) return
  window.open(
    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`,
    '_blank',
  )
}
</script>

<template>
  <div class="relative">
    <div v-if="toast" role="alert" class="absolute inset-x-0 top-0 z-20 flex items-center justify-center gap-1.5 py-1.5 px-4 text-[11px] font-bold text-white shadow-sm" :class="toast.ok ? 'bg-primary' : 'bg-error'">
      <span class="material-symbols-outlined fill-icon" style="font-size:14px">{{ toast.ok ? 'check_circle' : 'error' }}</span>
      {{ toast.message }}
    </div>

    <BaseSwipeCard ref="baseCard" :disabled="updating" :swipeable="true" :pressable="true" :right-actions="1" :left-actions="3" @swipe-right="advanceStatus" @tap="emit('open', appointment)">
      <template #right-panel>
        <div class="absolute inset-0 bg-primary flex items-center text-on-primary">
          <div class="flex w-16 shrink-0 flex-col items-center justify-center gap-0.5 text-center" :class="!next ? 'opacity-50' : ''">
            <span class="material-symbols-outlined text-[20px]" :class="updating ? 'animate-spin' : 'fill-icon'">{{ updating ? 'sync' : action?.icon || 'check_circle' }}</span>
            <span class="font-label text-[8px] font-bold uppercase tracking-wide">{{ updating ? 'Saving…' : action ? `Swipe to ${action.label}` : 'Done' }}</span>
          </div>
        </div>
      </template>

      <template #left-panel>
        <div class="absolute inset-0 bg-primary/80 flex items-center justify-end text-on-primary">
          <button :disabled="!appointment.phone" :class="['flex w-16 shrink-0 flex-col items-center gap-0.5 transition-all', appointment.phone ? 'hover:scale-110' : 'opacity-30 cursor-not-allowed']" @click.stop="callCustomer">
            <span class="material-symbols-outlined text-[20px]">call</span><span class="font-label text-[8px] font-bold uppercase">Call</span>
          </button>
          <button :disabled="!canReschedule" :class="['flex w-16 shrink-0 flex-col items-center gap-0.5 transition-all', canReschedule ? 'hover:scale-110' : 'opacity-30 cursor-not-allowed']" @click.stop="canReschedule && emit('reschedule', appointment.appointmentId)">
            <span class="material-symbols-outlined text-[20px]">event_repeat</span><span class="font-label text-[8px] font-bold uppercase">Reschedule</span>
          </button>
          <button :disabled="!(appointment.location || appointment.address)" :class="['flex w-16 shrink-0 flex-col items-center gap-0.5 transition-all', appointment.location || appointment.address ? 'hover:scale-110' : 'opacity-30 cursor-not-allowed']" @click.stop="openMaps">
            <span class="material-symbols-outlined text-[20px]">near_me</span><span class="font-label text-[8px] font-bold uppercase">Route</span>
          </button>
        </div>
      </template>

      <BaseRowCard
        :line1="customerLabel"
        :density="variant === 'pending' ? 'roomy' : 'compact'"
      >
        <template #lead>
          <CardLeadingIcon
            :icon="updating ? 'sync' : vehicle?.icon ?? config.icon"
            :tone="config.tone"
            size="md"
            :label="vehicle?.label ?? 'Appointment'"
            :class="updating ? 'animate-spin' : ''"
          />
        </template>
        <template #line1>
          <span class="flex min-w-0 items-center gap-1.5">
            <span class="truncate">{{ customerLabel }}</span>
          </span>
        </template>
        <template #top-end>
          <BaseBadge :label="config.label" size="sm" :uppercase="true" :tone="config.tone" />
        </template>
        <template v-if="appointment.address" #line2>
          {{ appointment.address }}
        </template>
        <template v-if="variant === 'pending'" #line3>
          <span class="flex items-center gap-2 mt-1 text-xs text-on-surface-variant">
            <span class="material-symbols-outlined text-primary text-[11px]">calendar_today</span><span>{{ formattedDate }}</span>
            <span class="material-symbols-outlined text-primary text-[11px]">schedule</span><span>{{ appointment.timeSlot }}</span>
          </span>
        </template>
      </BaseRowCard>
    </BaseSwipeCard>
    <button
      v-if="canFinishClosing"
      type="button"
      class="min-h-11 px-4 text-sm font-bold text-primary disabled:opacity-50"
      :disabled="updating"
      @click="finishClosing"
    >
      {{ updating ? 'Closing…' : 'Finish closing' }}
    </button>
  </div>
</template>
