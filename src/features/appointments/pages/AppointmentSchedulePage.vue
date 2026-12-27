<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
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

// A legacy PICKUP_DELIVERY appointment is listed under both types.
const typeItems = computed(() => dailyItems.value.filter((item) => item.appointmentType === type.value || item.appointmentType === 'PICKUP_DELIVERY'))
const itemsBySlot = computed(() => Object.fromEntries(
  slots.map((slot) => [slot.value, typeItems.value.filter((item) => item.timeSlot === slot.value)]),
))

onMounted(() => void store.loadDate(selectedDate.value))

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
        :title="slot.label"
        :icon="slot.icon"
        :count="itemsBySlot[slot.value].length"
        count-label="Tasks"
        :top-divider="index > 0"
        :loading="loading"
        :error="error"
        :empty="itemsBySlot[slot.value].length === 0"
        empty-text="No appointments"
        collapsible
        :default-collapsed="!loading && !error && itemsBySlot[slot.value].length === 0"
        :skeleton-rows="2"
        skeleton-avatar-class="w-12 h-12"
      >
        <AppointmentCard
          v-for="appointment in itemsBySlot[slot.value]"
          :key="appointment.appointmentId"
          :appointment="appointment"
          :on-status-update="store.updateStatus"
          @reschedule="openReschedule"
          @open="openAppointment"
        />
      </ListContainer>
      <div class="h-12" aria-hidden="true" />
    </ScrollRegion>

    <AppointmentTypeSwitch :type="type" @select="type = $event" />
  </AppLayout>
</template>
