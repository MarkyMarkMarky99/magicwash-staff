<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch, type ComponentPublicInstance } from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import AppLayout from '@/shared/layouts/AppLayout.vue'
import ScrollRegion from '@/shared/components/ScrollRegion.vue'
import { invalidate } from '@/shared/api/response-cache'
import ListContainer from '@/shared/components/ListContainer.vue'
import type { AppointmentListDto } from '@/data/appointments/appointment.service'
import { useAppointmentStore } from '@/data/appointments/appointment.store'
import { useCan } from '@/data/auth/use-can'
import { appointmentDateFromString, toAppointmentDate } from '../utils/appointment-date'
import { appointmentTarget } from '../utils/appointment-target'
import AppointmentCard from '../components/AppointmentCard.vue'
import AppointmentTypeSwitch from '../components/AppointmentTypeSwitch.vue'
import AppointmentMoveBar from '../components/AppointmentMoveBar.vue'
import { useAppointmentDrag, type AppointmentDrop } from '../composables/useAppointmentDrag'
import { applyAppointmentMove, isLiftableStatus, type AppointmentMove } from '../utils/appointment-order'
import DateTabs from '@/shared/components/DateTabs.vue'

const router = useRouter()
const can = useCan()
const store = useAppointmentStore()
const { dailyItems, error, loading, selectedDate } = storeToRefs(store)
const initialDate = appointmentDateFromString(selectedDate.value)
const navYear = ref(initialDate.getFullYear())
const navMonth = ref(initialDate.getMonth())
const slots = [
  { value: '10:00-12:00', label: '10:00–12:00', icon: 'partly_cloudy_day' },
  { value: '13:00-15:00', label: '13:00–15:00', icon: 'wb_sunny' },
  { value: '15:00-17:00', label: '15:00–17:00', icon: 'wb_twilight' },
  { value: '18:00-20:00', label: '18:00–20:00', icon: 'nights_stay' },
] as const

const type = ref<'PICKUP' | 'DELIVERY'>('PICKUP')

const scheduleItems = dailyItems
const moveAppointment = store.moveAppointment

const pendingMove = ref<AppointmentMove | null>(null)
const shownItems = computed(() => pendingMove.value ? applyAppointmentMove(scheduleItems.value, pendingMove.value) : scheduleItems.value)

// A legacy PICKUP_DELIVERY appointment is listed under both types.
const typeItems = computed(() => shownItems.value.filter((item) => item.appointmentType === type.value || item.appointmentType === 'PICKUP_DELIVERY'))
const itemsBySlot = computed(() => Object.fromEntries(
  slots.map((slot) => [slot.value, typeItems.value.filter((item) => item.timeSlot === slot.value)]),
))

onMounted(() => void store.loadDate(selectedDate.value))

const canReorder = computed(() => can('PATCH', '/appointments/route-order'))
const saving = ref(false)
const cards = ref<InstanceType<typeof AppointmentCard>[]>([])
const slotLists = new Map<string, InstanceType<typeof ListContainer>>()

function setSlotList(slot: string, list: Element | ComponentPublicInstance | null) {
  if (list) slotLists.set(slot, list as InstanceType<typeof ListContainer>)
}

const notice = ref<{ message: string; tone: 'info' | 'error'; undo?: AppointmentMove } | null>(null)
let noticeTimer: ReturnType<typeof setTimeout> | undefined

function showNotice(next: typeof notice.value) {
  clearTimeout(noticeTimer)
  notice.value = next
  if (next) noticeTimer = setTimeout(() => { notice.value = null }, 5000)
}

watch(selectedDate, () => showNotice(null))
onBeforeUnmount(() => clearTimeout(noticeTimer))

async function saveMove(move: AppointmentMove): Promise<boolean> {
  showNotice(null)
  saving.value = true
  pendingMove.value = move
  try {
    await moveAppointment(move)
    return true
  } catch (reason) {
    showNotice({ tone: 'error', message: reason instanceof Error && reason.message ? reason.message : 'Unable to move appointment' })
    return false
  } finally {
    pendingMove.value = null
    saving.value = false
  }
}

async function dropAppointment({ appointmentId, fromSlot, toSlot, fromIds, toIds }: AppointmentDrop) {
  slotLists.get(toSlot)?.expand()
  const date = selectedDate.value
  const saved = await saveMove({ appointmentId, timeSlot: toSlot, orderedIds: toIds })
  if (!saved || fromSlot === toSlot || date !== selectedDate.value) return
  showNotice({
    tone: 'info',
    message: `Moved to ${slots.find((slot) => slot.value === toSlot)?.label}`,
    undo: { appointmentId, timeSlot: fromSlot, orderedIds: fromIds },
  })
}

function undoMove() {
  const undo = notice.value?.undo
  if (undo && !saving.value) void saveMove(undo)
}

const { lifted, vReorderList } = useAppointmentDrag({
  canLift: () => canReorder.value && !saving.value,
  onLift: (item) => cards.value.find((card) => card.$el === item)?.cancelGesture(),
  onDrop: (drop) => void dropAppointment(drop),
})

function selectDate(date: string) {
  void store.loadDate(date)
}

function previousMonth() {
  if (navMonth.value === 0) {
    navYear.value -= 1
    navMonth.value = 11
  } else {
    navMonth.value -= 1
  }
  selectDate(`${navYear.value}-${String(navMonth.value + 1).padStart(2, '0')}-01`)
}

function nextMonth() {
  if (navMonth.value === 11) {
    navYear.value += 1
    navMonth.value = 0
  } else {
    navMonth.value += 1
  }
  selectDate(`${navYear.value}-${String(navMonth.value + 1).padStart(2, '0')}-01`)
}

function openReschedule(appointmentId: string) {
  router.push({ name: 'appointment-reschedule', params: { appointmentId } })
}

function openAppointment(appointment: AppointmentListDto) {
  const target = appointmentTarget(appointment, can)
  if (target) router.push(target)
}

async function refreshList(): Promise<void> {
  invalidate('/api/appointments')
  await store.refreshDate()
}
</script>

<template>
  <AppLayout>
    <div class="flex-none bg-primary text-on-primary w-full min-w-0">
      <DateTabs :year="navYear" :month="navMonth" :selected-date="selectedDate" @date-select="selectDate" @prev-month="previousMonth" @next-month="nextMonth" />
    </div>

    <ScrollRegion as="main" class="pb-20 w-full bg-surface min-w-0">
      <ListContainer :refresh="refreshList"
        v-for="(slot, index) in slots"
        :key="`${slot.value}-${selectedDate}`"
        :ref="(list) => setSlotList(slot.value, list)"
        :force-open="lifted"
        :pull-locked="lifted"
        :title="slot.label"
        :icon="slot.icon"
        :count="itemsBySlot[slot.value].length"
        count-label="Tasks"
        :top-divider="index > 0"
        :loading="loading"
        :error="error"
        collapsible
        :default-collapsed="!loading && !error && itemsBySlot[slot.value].length === 0"
        :skeleton-rows="2"
        skeleton-avatar-class="w-12 h-12"
      >
        <div v-reorder-list class="reorder-list flow-root divide-y divide-outline-variant/10" :data-slot="slot.value">
          <AppointmentCard
            v-for="appointment in itemsBySlot[slot.value]"
            :key="appointment.appointmentId"
            ref="cards"
            :class="{ 'reorder-item': canReorder }"
            :data-appointment-id="appointment.appointmentId"
            :data-locked="!isLiftableStatus(appointment.status)"
            :appointment="appointment"
            :on-status-update="store.updateStatus"
            @reschedule="openReschedule"
            @open="openAppointment"
          />
          <p v-if="lifted" :class="{ 'reorder-drop-filled': itemsBySlot[slot.value].length > 0 }" class="reorder-drop m-2 rounded-[14px] border-2 border-dashed border-outline-variant px-4 py-4 text-center text-sm text-on-surface-variant">Drop here</p>
          <p v-else-if="itemsBySlot[slot.value].length === 0" class="px-6 py-4 text-sm text-on-surface-variant italic">No appointments</p>
        </div>
      </ListContainer>
      <div class="h-12" aria-hidden="true" />
    </ScrollRegion>

    <AppointmentMoveBar
      :message="notice?.message ?? ''"
      :tone="notice?.tone ?? 'info'"
      :action-label="notice?.undo ? 'Undo' : undefined"
      @action="undoMove"
    />
    <AppointmentTypeSwitch :type="type" @select="type = $event" />
  </AppLayout>
</template>

<style>
.reorder-item {
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.reorder-item > * {
  transition: scale 150ms ease, box-shadow 150ms ease;
}

.reorder-chosen {
  position: relative;
  z-index: 30;
}

.reorder-chosen > *,
.reorder-fallback > * {
  scale: 1.03;
  box-shadow: 0 12px 28px color-mix(in srgb, var(--color-on-surface) 28%, transparent);
}

.reorder-fallback {
  opacity: 1 !important;
}

.reorder-ghost {
  background: color-mix(in srgb, var(--color-primary) 8%, transparent);
}

.reorder-ghost > * {
  visibility: hidden;
  scale: 1;
  box-shadow: none;
}

.reorder-list:has(> [data-appointment-id]) > .reorder-drop-filled {
  display: none;
}

@media (prefers-reduced-motion: reduce) {
  .reorder-item > * {
    transition: none;
  }
}
</style>
