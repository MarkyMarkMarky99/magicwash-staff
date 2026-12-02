<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useAppointmentStore } from '@/data/appointments/appointment.store'
import { useOperatorStore } from '@/data/operator/operator.store'
import { useScannerGunInput } from '@/shared/composables/useScannerGunInput'
import { useAuthStore } from '@/data/auth/auth.store'
import { useCustomerStore } from '@/data/customers/customer.store'
import { usePriceListStore } from '@/data/price-list/price-list.store'
import { useStaffStore } from '@/data/staff/staff.store'
import { appointmentPendingCountKey } from '@/shared/appointment-pending-count'
import { staffSignedInKey } from '@/shared/staff-session'
import { agentsUnreadByAgentKey, agentsUnreadKey } from '@/shared/agents-unread'
import { APP_Z_INDEX_CLASS } from '@/shared/layouts/z-index'
import { useNavDrawer } from '@/shared/composables/use-nav-drawer'
import { useRoute, useRouter } from 'vue-router'
import NavSidebar from '@/shared/components/NavSidebar.vue'
import AppHeader from '@/shared/components/AppHeader.vue'
import InlineNotice from '@/shared/components/InlineNotice.vue'
import PickerOverlay from '@/shared/layouts/PickerOverlay.vue'
import LaundryItemDetailView from '@/features/laundry-items/components/LaundryItemDetailView.vue'
import { useAppGarmentScan } from '@/app/composables/useAppGarmentScan'
import { useAgentsUnread } from '@/app/composables/useAgentsUnread'
import { useAgentBubble } from '@/app/composables/useAgentBubble'
import AgentFloatingBubble from '@/features/agents/components/AgentFloatingBubble.vue'
import { preloadDocumentScanner } from '@/features/orders/utils/document-scanner-model'

const appointmentStore = useAppointmentStore()
const customerStore = useCustomerStore()
const staffStore = useStaffStore()
const priceListStore = usePriceListStore()
const authStore = useAuthStore()
const operatorStore = useOperatorStore()
const isDevice = computed(() => authStore.status === 'signedIn' && authStore.staff?.role === 'device')
useScannerGunInput(operatorStore.scanCard, isDevice, { staffCards: 'only' })
const garmentScan = useAppGarmentScan(() => authStore.status === 'signedIn')
const { tagId: scannedGarmentId, notice: garmentScanNotice } = garmentScan
const shellMounted = ref(false)
onMounted(() => { shellMounted.value = true })
useScannerGunInput(garmentScan.scan, garmentScan.enabled)
const { pendingCount } = storeToRefs(appointmentStore)
const route = useRoute()
const router = useRouter()
const pageKey = computed(() => {
  if (route.name === 'direct-chat') return `dm:${route.params.conversationId}:${authStore.staff?.staffId ?? 'signed-out'}`
  if (route.name === 'order-create-intake' || route.name === 'order-continue-intake') return route.path
  return undefined
})
const { isOpen: drawerOpen, close: closeDrawer } = useNavDrawer()
const appShell = ref<HTMLElement | null>(null)
const isPublicRoute = computed(() => route.meta.public === true)

type Drag = {
  pointerId: number
  startX: number
  startY: number
  openOffset: number
  mode: 'pending' | 'dragging' | 'ignored'
  positions: { x: number; time: number }[]
}

let drag: Drag | null = null
let suppressClick = false

function clearDragStyles() {
  const shell = appShell.value
  if (!shell) return
  shell.style.removeProperty('translate')
  shell.style.removeProperty('border-radius')
  shell.style.removeProperty('box-shadow')
  shell.style.removeProperty('transition')
}

watch(drawerOpen, (open) => {
  if (!open) {
    drag = null
    clearDragStyles()
  }
}, { flush: 'post' })

function onClosePointerDown(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary || !appShell.value) return
  const openOffset = Math.min(appShell.value.getBoundingClientRect().width * 0.78, 320)
  if (openOffset <= 0) return
  const layer = event.currentTarget as HTMLElement
  layer.setPointerCapture(event.pointerId)
  suppressClick = false
  drag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    openOffset,
    mode: 'pending',
    positions: [{ x: event.clientX, time: event.timeStamp }],
  }
}

function onClosePointerMove(event: PointerEvent) {
  if (!drag || drag.pointerId !== event.pointerId || drag.mode === 'ignored') return
  const dx = event.clientX - drag.startX
  const dy = event.clientY - drag.startY
  if (drag.mode === 'pending') {
    if (Math.hypot(dx, dy) < 8) return
    drag.mode = Math.abs(dy) > Math.abs(dx) ? 'ignored' : 'dragging'
    if (drag.mode === 'ignored') return
  }

  const offset = Math.max(0, Math.min(drag.openOffset, drag.openOffset + dx))
  const progress = offset / drag.openOffset
  const shell = appShell.value
  if (!shell) return
  shell.style.transition = 'none'
  shell.style.translate = `${offset}px 0`
  shell.style.borderRadius = `${36 * progress}px`
  shell.style.boxShadow = `-8px 0 32px color-mix(in srgb, var(--color-on-surface) ${25 * progress}%, transparent)`
  drag.positions.push({ x: event.clientX, time: event.timeStamp })
  while (drag.positions.length > 2 && drag.positions[1]!.time < event.timeStamp - 100) {
    drag.positions.shift()
  }
}

function onClosePointerUp(event: PointerEvent) {
  if (!drag || drag.pointerId !== event.pointerId) return
  const currentDrag = drag
  drag = null
  const dx = event.clientX - currentDrag.startX
  const dy = event.clientY - currentDrag.startY
  if (currentDrag.mode !== 'dragging') {
    suppressClick = Math.hypot(dx, dy) >= 8
    return
  }

  suppressClick = true
  const offset = Math.max(0, Math.min(currentDrag.openOffset, currentDrag.openOffset + dx))
  const first = currentDrag.positions.find(position => position.time >= event.timeStamp - 100)
    ?? currentDrag.positions.at(-1)!
  const velocity = (event.clientX - first.x) / Math.max(1, event.timeStamp - first.time)
  if (offset <= currentDrag.openOffset * 0.7 || velocity < -0.5) {
    closeDrawer()
  } else {
    clearDragStyles()
  }
}

function onClosePointerCancel(event: PointerEvent) {
  if (!drag || drag.pointerId !== event.pointerId) return
  drag = null
  suppressClick = true
  clearDragStyles()
}

function onCloseClick() {
  if (suppressClick) {
    suppressClick = false
    return
  }
  closeDrawer()
}

watch(() => route.path, () => {
  if (!drawerOpen.value) return
  const query = { ...route.query }
  delete query.menu
  void router.replace({ query })
})

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') closeDrawer()
}

provide(appointmentPendingCountKey, pendingCount)
provide(staffSignedInKey, computed(() => authStore.status === 'signedIn'))
const agentsUnread = useAgentsUnread(() => authStore.role, () => authStore.staff?.staffId ?? null)
provide(agentsUnreadKey, agentsUnread.total)
provide(agentsUnreadByAgentKey, agentsUnread.byAgent)
const { bubble: agentBubble, dismiss: dismissAgentBubble } = useAgentBubble(() => agentsUnread.latest.value, () => agentsUnread.aiTotal.value, () => authStore.staff?.staffId ?? null)

function openAgentBubble(): void {
  const bubble = agentBubble.value
  if (bubble) void router.push({ name: 'team-agent-chat', params: { agentId: bubble.agentId } })
}

// Keep the schedule and pending badge ready from the same backend-backed store.
onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  await router.isReady()
  if (isPublicRoute.value) return
  preloadDocumentScanner()
  void authStore.ready()
  const stopPrefetch = watch(() => authStore.status, (status) => {
    if (status !== 'signedIn') return
    void appointmentStore.loadInitial()
    void customerStore.loadCustomers()
    void staffStore.load()
    void priceListStore.load()
    queueMicrotask(() => stopPrefetch())
  }, { immediate: true })
})

onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div class="app-column relative h-full overflow-hidden bg-surface" :class="{ 'pt-14': isDevice }">
    <div v-if="isDevice" role="status" class="fixed inset-x-0 top-0 z-[100] bg-primary px-4 py-3 text-center font-label text-lg font-bold text-on-primary shadow-lg">
      {{ operatorStore.name ? `ผู้ใช้งาน: ${operatorStore.name}` : 'ยิงบัตรพนักงานก่อนทำงาน' }}
    </div>
    <div v-if="isDevice && operatorStore.notice" role="alert" class="fixed inset-x-4 bottom-4 z-[100] rounded-xl bg-error-container px-4 py-3 text-center font-body text-on-error-container shadow-lg">{{ operatorStore.notice }}</div>
    <div v-if="garmentScanNotice" class="app-column fixed inset-x-0 bottom-4 z-[100] px-4">
      <InlineNotice tone="error" dismissible @dismiss="garmentScanNotice = null">{{ garmentScanNotice }}</InlineNotice>
    </div>
    <NavSidebar v-if="!isPublicRoute" :open="drawerOpen" @sign-out="authStore.signOut()" />

    <div
      ref="appShell"
      class="app-column relative flex h-full flex-col overflow-hidden bg-surface transition-[translate,border-radius,box-shadow] duration-[320ms] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none sm:border-x sm:border-outline-variant/30 sm:shadow-2xl"
      :class="drawerOpen ? 'translate-x-[min(78%,320px)] rounded-[36px] shadow-[-8px_0_32px_color-mix(in_srgb,var(--color-on-surface)_25%,transparent)]' : ''"
      :inert="drawerOpen"
    >
      <div
        id="overlay-root"
        :class="['pointer-events-none absolute inset-0 sm:-inset-px', APP_Z_INDEX_CLASS.overlay]"
      />

      <RouterView v-slot="{ Component }">
      <!-- Form pages must not be cached: their component-local refs would otherwise survive across subjects. `exclude` matches component names, so renaming one of these files silently removes it from this list. -->
      <KeepAlive
        :exclude="['WashQueuePage', 'CreateAppointmentPage', 'RescheduleAppointmentPage', 'InvoiceCreatePage', 'InvoicePaymentFormPage', 'InvoicePaymentReviewPage', 'CustomerFormPage', 'CustomerPackageCreatePage', 'PriceListFormPage', 'PriceListItemCreatePage', 'PackageFormPage', 'IssueReportFormPage', 'OrderCreatePage', 'CorporateOrderPage', 'OrderIntakePage', 'LaundryItemRegisterPage', 'LaundryItemDetailPage', 'StaffFormPage', 'AgentChatPage', 'TeamAgentChatRoute', 'DirectChatPage']"
      >
        <component :is="Component" :key="pageKey" />
      </KeepAlive>
      </RouterView>
      <AgentFloatingBubble
        v-if="shellMounted && agentBubble"
        :agent-id="agentBubble.agentId"
        :name="agentBubble.name"
        :text="agentBubble.text"
        :count="agentBubble.count"
        @open="openAgentBubble"
        @dismiss="dismissAgentBubble"
      />
    </div>
    <PickerOverlay v-if="shellMounted && scannedGarmentId !== null" open size="full" :draggable="false" ariaLabel="Garment detail" :close-button="false" @close="garmentScan.close">
      <template #header><AppHeader :back-action="garmentScan.close" /></template>
      <LaundryItemDetailView v-if="scannedGarmentId" :key="scannedGarmentId" :tag-id="scannedGarmentId" :initial-garment="garmentScan.initialGarment.value" :initial-loads="garmentScan.initialLoads.value" />
    </PickerOverlay>

    <button
      v-if="drawerOpen"
      type="button"
      aria-label="Close menu"
      class="app-column absolute inset-0 z-[70] h-full translate-x-[min(78%,320px)] cursor-default rounded-[36px] border-0 bg-transparent p-0 [touch-action:pan-y]"
      @pointerdown="onClosePointerDown"
      @pointermove="onClosePointerMove"
      @pointerup="onClosePointerUp"
      @pointercancel="onClosePointerCancel"
      @click="onCloseClick"
    />
  </div>
</template>
