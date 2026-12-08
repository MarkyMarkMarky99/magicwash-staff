<script setup lang="ts">
import type { z } from 'zod'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { LocationQueryRaw } from 'vue-router'
import { useRoute, useRouter } from 'vue-router'
import type { washQueueRowSchema, washQueueUpdateSchema } from '@contracts/wash-queue/wash-queue-api.schema'
import { useWashQueueStore } from '@/data/wash-queue/wash-queue.store'
import { defaultWashOptions, type WashOptions } from '../wash-options'
import { useWashProgramsStore } from '@/data/wash-programs/wash-programs.store'
import { useWashProductsStore } from '@/data/wash-products/wash-products.store'
import { useMachinesStore } from '@/data/machines/machines.store'
import { useAuthStore } from '@/data/auth/auth.store'
import { useStaffStore } from '@/data/staff/staff.store'
import { ApiError } from '@/shared/api/api-client'
import { uploadWashQueuePhoto } from '@/data/wash-queue/wash-queue.service'
import { MAX_ORDER_IMAGE_WEIGHT_KG, parseWeightKg } from '@shared/utils/item-quantity'
import { bangkokToday } from '@shared/utils/bangkok-datetime'
import ConfirmOverlay from '@/shared/layouts/ConfirmOverlay.vue'
import ListPageLayout from '@/shared/layouts/ListPageLayout.vue'
import CameraOverlay from '@/shared/components/CameraOverlay.vue'
import GenericTabs from '@/shared/components/GenericTabs.vue'
import { invalidate } from '@/shared/api/response-cache'
import ListContainer from '@/shared/components/ListContainer.vue'
import PhotoViewer from '@/shared/components/PhotoViewer.vue'
import WeightPrompt from '@/shared/components/WeightPrompt.vue'
import { UNLOAD_WEIGH_REQUIRED } from '../unload-policy'
import { machineLabel, modeOfMachineId, type MachineMode } from '../machine-label'
import { machineTagLetter, nextTagCode, TAG_CODE_PATTERN } from '../tag-code'
import { useQueryOverlay } from '../composables/useQueryOverlay'
import { useNow } from '../composables/useNow'
import { useWeighFlow } from '../composables/useWeighFlow'
import WashQueueModeSwitch from '../components/WashQueueModeSwitch.vue'
import WashQueueNotice from '../components/WashQueueNotice.vue'
import WashQueuePhotoButton from '../components/WashQueuePhotoButton.vue'
import WashQueueBookDialog from '../components/WashQueueBookDialog.vue'
import WashQueueDetailSheet from '../components/WashQueueDetailSheet.vue'
import WashQueueRow, { type WashQueueRowAction } from '../components/WashQueueRow.vue'
import WashQueueSection from '../components/WashQueueSection.vue'

type WashQueueUpdate = z.infer<typeof washQueueUpdateSchema>
type WashQueueDto = z.infer<typeof washQueueRowSchema>

const route = useRoute()
const router = useRouter()
const store = useWashQueueStore()
const machines = useMachinesStore()
const products = useWashProductsStore()
const programs = useWashProgramsStore()
const auth = useAuthStore()
const staff = useStaffStore()
const weigh = useWeighFlow()
const now = useNow()
const photo = useQueryOverlay('photo')
const detail = useQueryOverlay('basket')
const detailRow = computed(() => store.items.find(row => row.id === detail.id.value))
// Booking camera: `?shoot=book` sits on top of the booking dialog and closes with Back.
const shoot = useQueryOverlay('shoot')
const photoUrl = ref('')
const rawWeight = ref('')
const weightError = ref<string | null>(null)
const draftWeight = computed(() => parseWeightKg(rawWeight.value))
// Weight is optional: only a typed value that does not parse blocks the photo and the booking.
const weightValid = computed(() => !rawWeight.value.trim() || draftWeight.value !== null)
const draftMachineId = ref<string | null>(null)
const draftTagCode = ref<string | null>(null)
// Once staff type a tag, the automatic one stops following the machine and the queue.
const draftTagEdited = ref(false)
const draftWashOptions = ref<WashOptions | null>(null)
const draftOpen = ref(false)
const uploading = ref(false)
const saving = ref(false)
const busyIds = ref(new Set<string>())
const pendingActs = new Set<string>()
const cancelRow = ref<WashQueueDto | null>(null)
const errorMessage = ref<string | null>(null)
const bookError = ref<string | null>(null)
const rowErrors = ref(new Map<string, string>())
const unloadRowId = computed(() => weigh.target.value?.startsWith('unload:') ? weigh.target.value.slice('unload:'.length) : null)
const weighTitle = computed(() => unloadRowId.value ? 'Weigh the washed basket' : 'Weigh the basket')
const weighDescription = computed(() => `Put the ${unloadRowId.value ? 'washed ' : ''}basket on the scale and enter its weight. The photo you take next must show the basket on the scale.`)
const activePhoto = computed(() => photo.id.value)

const mode = computed<MachineMode>(() => {
  const raw = route.query.mode
  return (Array.isArray(raw) ? raw[0] : raw) === 'dryer' ? 'dryer' : 'washer'
})
const modeRows = computed(() => store.items.filter(row => modeOfMachineId(row.machineId) === mode.value))
const inMachine = computed(() => modeRows.value.filter(row => row.status === 'In Progress'))
const waiting = computed(() => modeRows.value.filter(row => row.status === 'Pending'))
const ready = computed(() => modeRows.value.filter(row => row.status === 'Completed'))
// FIFO is per machine: a basket's position is counted among the waiting baskets of its own machine.
const waitingPosition = computed(() => {
  const seen = new Map<string, number>()
  const positions = new Map<string, number>()
  for (const row of waiting.value) {
    const key = row.machineId ?? ''
    const position = (seen.get(key) ?? 0) + 1
    seen.set(key, position)
    positions.set(row.id, position)
  }
  return positions
})
const pickerMachines = computed(() => machines.items.filter(machine => machine.status === 'ACTIVE' && machine.type === (mode.value === 'dryer' ? 'DRY' : 'WSH')))
// Washer bookings start on the first active program; it may arrive after the dialog opens.
watch(() => programs.items, () => {
  if (draftOpen.value && mode.value === 'washer' && draftWashOptions.value === null) draftWashOptions.value = defaultWashOptions(programs.active())
})
const washOptionsChosen = computed(() => mode.value === 'dryer' || (draftWashOptions.value !== null && draftWashOptions.value.steps.length > 0))
const machineChosen = computed(() => pickerMachines.value.some(machine => machine.id === draftMachineId.value))
const tagValid = computed(() => draftTagCode.value !== null && TAG_CODE_PATTERN.test(draftTagCode.value))
// The booking starts on the first machine of the mode and the next free tag for that machine today; both may
// arrive after the dialog opens, and the tag follows machine changes and queue reloads until staff edit it.
watch([draftOpen, pickerMachines], () => {
  if (draftOpen.value && !machineChosen.value) draftMachineId.value = pickerMachines.value[0]?.id ?? null
})
watch([draftOpen, draftMachineId, () => machines.items, () => store.items], () => {
  if (!draftOpen.value || draftTagEdited.value) return
  const letter = machineTagLetter(draftMachineId.value, machines.items)
  draftTagCode.value = letter ? nextTagCode(letter, store.items, bangkokToday()) : null
})
const tabKeys = ['all', 'waiting', 'in-machine', 'ready'] as const
type TabKey = typeof tabKeys[number]
const activeTab = computed<TabKey>(() => {
  const raw = route.query.tab
  const first = Array.isArray(raw) ? raw[0] : raw
  return tabKeys.find(key => key === first) ?? 'waiting'
})
const tabs = computed(() => [
  { key: 'all', label: 'All', count: inMachine.value.length + waiting.value.length + ready.value.length },
  { key: 'waiting', label: 'Waiting', count: waiting.value.length },
  { key: 'in-machine', label: 'In machine', count: inMachine.value.length },
  { key: 'ready', label: 'Ready', count: ready.value.length },
])
const tabEmptyText = { all: 'No baskets in the queue. Tap Photo to book one.', waiting: 'No baskets waiting.', 'in-machine': 'No baskets in the machine.', ready: 'No baskets ready for pickup.' } as const
const showMachine = computed(() => (activeTab.value === 'all' || activeTab.value === 'in-machine') && inMachine.value.length > 0)
const showWaiting = computed(() => (activeTab.value === 'all' || activeTab.value === 'waiting') && waiting.value.length > 0)
const showReady = computed(() => (activeTab.value === 'all' || activeTab.value === 'ready') && ready.value.length > 0)
const showPlaceholder = computed(() => (store.loading && !store.items.length) || (Boolean(store.error) && !store.items.length))
// With nothing to list, the active tab's section still shows its header, the Photo button and an empty line.
const emptySection = computed(() => showPlaceholder.value || showMachine.value || showWaiting.value || showReady.value
  ? null
  : activeTab.value === 'in-machine' ? 'machine' : activeTab.value === 'ready' ? 'ready' : 'waiting')
const emptyText = computed(() => tabEmptyText[activeTab.value])
const topSection = computed(() => showMachine.value ? 'machine' : showWaiting.value ? 'waiting' : showReady.value ? 'ready' : emptySection.value)
const images = computed(() => ['In Progress', 'Pending', 'Completed'].flatMap(status => store.items.filter(row => row.status === status)).flatMap(row => [
  { id: row.id, src: row.photoUrl, alt: 'Basket on the scale before washing' },
  ...(row.unloadPhotoUrl ? [{ id: `${row.id}:after`, src: row.unloadPhotoUrl, alt: 'Basket on the scale after washing' }] : []),
]))
const cancelDescription = computed(() => cancelRow.value?.status === 'Pending'
  ? 'This basket will leave the wash queue.'
  : `This basket is already ${cancelRow.value?.status === 'Completed' ? 'ready for pickup' : 'in a machine'}. Cancelling closes it and removes it from the queue.`)
const notice = computed(() => errorMessage.value ?? (store.items.length ? store.error : null))
let timer: ReturnType<typeof setInterval> | undefined
const rowHandles = new Map<string, { close: () => void; contains: (target: Node) => boolean }>()
let openRowId: string | null = null
const rowErrorTimers = new Map<string, ReturnType<typeof setTimeout>>()

function isMine(row: WashQueueDto): boolean {
  return row.createdBy === auth.staff?.staffId
}
// Right swipe: Load, Unload or Pick up.
function primaryAction(row: WashQueueDto): 'load' | 'unload' | 'collect' | null {
  if (row.status === 'Pending') return 'load'
  if (row.status === 'In Progress') return 'unload'
  return row.status === 'Completed' ? 'collect' : null
}
function bindRow(id: string, handle: unknown): void {
  if (handle) rowHandles.set(id, handle as { close: () => void; contains: (target: Node) => boolean })
  else rowHandles.delete(id)
}
function rowOpened(id: string): void {
  if (openRowId && openRowId !== id) rowHandles.get(openRowId)?.close()
  openRowId = id
}
function closeOpenRow(event: PointerEvent): void {
  const handle = openRowId ? rowHandles.get(openRowId) : undefined
  if (!handle || (event.target instanceof Node && handle.contains(event.target))) return
  handle.close()
  openRowId = null
}
function machineOf(row: WashQueueDto): string {
  return machineLabel(row.machineId, machines.items)
}
function changeTab(key: string): void {
  if (!tabKeys.includes(key as TabKey)) return
  const query: LocationQueryRaw = { ...route.query }
  if (key === 'waiting') delete query.tab
  else query.tab = key
  void router.replace({ query })
}
function changeMode(next: MachineMode): void {
  const query: LocationQueryRaw = { ...route.query }
  if (next === 'washer') delete query.mode
  else query.mode = next
  void router.replace({ query })
}
function chooseMachine(machineId: string): void {
  draftMachineId.value = machineId
}
function chooseTag(tagCode: string): void {
  draftTagEdited.value = true
  draftTagCode.value = tagCode.trim().toUpperCase() || null
}
// A failed row action shows on its card for six seconds; the page notice is the fallback when the row is no longer listed.
function setRowError(id: string, text: string | null): void {
  clearTimeout(rowErrorTimers.get(id))
  rowErrorTimers.delete(id)
  const next = new Map(rowErrors.value)
  if (text) {
    next.set(id, text)
    rowErrorTimers.set(id, setTimeout(() => setRowError(id, null), 6000))
  } else next.delete(id)
  rowErrors.value = next
}
function showRowError(id: string, text: string): void {
  if ([...inMachine.value, ...waiting.value, ...ready.value].some(row => row.id === id)) setRowError(id, text)
  else errorMessage.value = text
}
function setBusy(id: string, busy: boolean): void {
  const next = new Set(busyIds.value)
  if (busy) next.add(id)
  else next.delete(id)
  busyIds.value = next
}
async function capture(file: File): Promise<void> {
  const weight = weigh.weight.value
  const unloadId = unloadRowId.value
  const row = unloadId ? store.items.find(item => item.id === unloadId) : null
  if (!row || weight === null || busyIds.value.has(row.id)) return
  weigh.close()
  errorMessage.value = null
  await unload(row, weight, file)
}
function openDraft(): void {
  if (saving.value || uploading.value) return
  resetDraft()
  if (mode.value === 'washer') draftWashOptions.value = defaultWashOptions(programs.active())
  draftOpen.value = true
  refresh()
}
function showWeightError(): void {
  weightError.value = `Enter a weight greater than 0 and up to ${MAX_ORDER_IMAGE_WEIGHT_KG} kg, with at most 1 decimal place`
}
function updateWeight(value: string): void {
  rawWeight.value = value
  weightError.value = null
}
function takePhoto(): void {
  if (!weightValid.value) { showWeightError(); return }
  if (!saving.value && !uploading.value) shoot.open('book')
}
async function captureBook(file: File): Promise<void> {
  if (uploading.value) return
  shoot.close()
  uploading.value = true
  bookError.value = null
  try {
    photoUrl.value = await uploadWashQueuePhoto(file)
  } catch {
    bookError.value = 'Photo upload failed. Take another photo.'
  } finally {
    uploading.value = false
  }
}
async function unload(row: WashQueueDto, weight: number, file: File): Promise<void> {
  if (row.status !== 'In Progress') return
  setRowError(row.id, null)
  setBusy(row.id, true)
  try {
    const unloadPhotoUrl = await uploadWashQueuePhoto(file)
    await store.action(row.id, { action: 'unload', weightAfterKg: weight, unloadPhotoUrl })
  } catch (reason) {
    await store.load()
    showRowError(row.id, reason instanceof ApiError ? reason.message : 'Unload failed. Nothing was saved. Weigh the basket and try again.')
  } finally {
    setBusy(row.id, false)
  }
}
function resetDraft(): void {
  photoUrl.value = ''
  rawWeight.value = ''
  weightError.value = null
  draftMachineId.value = null
  draftTagCode.value = null
  draftTagEdited.value = false
  draftWashOptions.value = null
  bookError.value = null
}
function discardDraft(): void {
  if (saving.value) return
  draftOpen.value = false
  resetDraft()
}
async function submit(): Promise<void> {
  const machineId = draftMachineId.value
  const tagCode = draftTagCode.value
  const weightBeforeKg = draftWeight.value
  if (!photoUrl.value || !weightValid.value || !machineId || !machineChosen.value || !tagCode || !tagValid.value || !washOptionsChosen.value || saving.value || uploading.value) return
  saving.value = true
  bookError.value = null
  try {
    await store.create({ machineId, photoUrl: photoUrl.value, washOptions: mode.value === 'washer' ? draftWashOptions.value : null, weightBeforeKg, tagCode })
    draftOpen.value = false
    resetDraft()
  } catch (reason) {
    bookError.value = reason instanceof ApiError ? reason.message : 'Booking failed. Check your connection and try again.'
  } finally {
    saving.value = false
  }
}
// The busy veil shows for at most this long; the row then moves while the save finishes in the background.
const ROW_MOVE_HOLD_MS = 1200
async function act(row: WashQueueDto, kind: WashQueueRowAction): Promise<void> {
  if (busyIds.value.has(row.id) || pendingActs.has(row.id)) return
  setRowError(row.id, null)
  pendingActs.add(row.id)
  setBusy(row.id, true)
  errorMessage.value = null
  const done = store.action(row.id, { action: kind } satisfies WashQueueUpdate, ROW_MOVE_HOLD_MS)
  try {
    await Promise.race([done, new Promise(resolve => setTimeout(resolve, ROW_MOVE_HOLD_MS))]).catch(() => undefined)
    setBusy(row.id, false)
    await done
  } catch (reason) {
    showRowError(row.id, reason instanceof ApiError ? reason.message : 'Action failed. The queue was reloaded; try again.')
  } finally {
    setBusy(row.id, false)
    pendingActs.delete(row.id)
  }
}
function rowAction(row: WashQueueDto, kind: WashQueueRowAction): void {
  if (kind === 'cancel') cancelRow.value = row
  else if (kind === 'unload') {
    if (UNLOAD_WEIGH_REQUIRED) weigh.open(`unload:${row.id}`)
    else void act(row, 'unload')
  }
  else void act(row, kind)
}
function confirmCancel(): void {
  const row = cancelRow.value
  cancelRow.value = null
  if (row) void act(row, 'cancel')
}
function refresh(): void {
  if (!store.loading && !busyIds.value.size && !pendingActs.size && !saving.value) void store.load()
}
function refreshVisible(): void {
  if (document.visibilityState === 'visible') refresh()
}
onMounted(() => {
  void store.load()
  void machines.load()
  void products.load()
  void programs.load()
  if (!staff.directoryLoaded) void staff.loadDirectory()
  timer = setInterval(refresh, 30_000)
  document.addEventListener('visibilitychange', refreshVisible)
  document.addEventListener('pointerdown', closeOpenRow, true)
})
onUnmounted(() => {
  clearInterval(timer)
  for (const pending of rowErrorTimers.values()) clearTimeout(pending)
  document.removeEventListener('visibilitychange', refreshVisible)
  document.removeEventListener('pointerdown', closeOpenRow, true)
})

async function refreshList(): Promise<void> {
  invalidate('/api/wash-queue')
  await store.load()
}
</script>

<template>
  <ListPageLayout>
    <template #filters>
      <GenericTabs :tabs="tabs" :active-key="activeTab" @select="changeTab" />
    </template>

    <div v-if="notice || staff.directoryError || machines.error || products.error || programs.error" class="space-y-2 px-4 pt-3">
      <WashQueueNotice v-if="notice" tone="error" :message="notice" :dismissible="Boolean(errorMessage)" @dismiss="errorMessage = null" />
      <WashQueueNotice v-if="staff.directoryError" tone="warning" message="Could not load staff names." />
      <WashQueueNotice v-if="machines.error" tone="warning" :message="machines.error" />
      <WashQueueNotice v-if="programs.error" tone="warning" :message="programs.error" />
      <WashQueueNotice v-if="products.error" tone="warning" :message="products.error" />
    </div>

    <div v-if="!topSection" class="flex justify-end px-4 pt-3">
      <WashQueuePhotoButton :saving="uploading" :disabled="saving" @click="openDraft" />
    </div>

    <ListContainer :refresh="refreshList"
      v-if="showPlaceholder"
      title="Wash queue" icon="local_laundry_service" count-label="baskets"
      :loading="store.loading && !store.items.length" :error="store.items.length ? null : store.error"
      :skeleton-rows="3" skeleton-avatar-class="h-14 w-14"
    >
      <template #error>
        <div class="px-4 py-6 text-center">
          <p role="alert" class="text-sm text-error">{{ store.error }}</p>
          <button type="button" class="mt-3 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime" @click="store.load()">Try again</button>
        </div>
      </template>
    </ListContainer>

    <template v-else>

      <WashQueueSection v-if="showMachine || emptySection === 'machine'" title="In machine" subtitle="Unload when the cycle ends" framed>
        <template v-if="topSection === 'machine'" #action>
          <WashQueuePhotoButton :saving="uploading" :disabled="saving" @click="openDraft" />
        </template>
        <WashQueueRow v-for="row in inMachine" :key="row.id" :ref="(handle) => bindRow(row.id, handle)" :row="row" :sender="staff.nameOf(row.createdBy)" :machine="machineOf(row)" :program-name="programs.nameOf" :now="now" :mine="isMine(row)" :busy="busyIds.has(row.id)" :error="rowErrors.get(row.id) ?? null" :primary="primaryAction(row)" :cancellable="true" @open="detail.open(row.id)" @photo="photo.open" @action="rowAction(row, $event)" @opened="rowOpened(row.id)" />
        <li v-if="emptySection === 'machine'" class="px-1 py-4 text-sm italic text-on-surface-variant">{{ emptyText }}</li>
      </WashQueueSection>

      <WashQueueSection v-if="showWaiting || emptySection === 'waiting'" title="Waiting" subtitle="First in, first washed">
        <template v-if="topSection === 'waiting'" #action>
          <WashQueuePhotoButton :saving="uploading" :disabled="saving" @click="openDraft" />
        </template>
        <WashQueueRow v-for="row in waiting" :key="row.id" :ref="(handle) => bindRow(row.id, handle)" :row="row" :sender="staff.nameOf(row.createdBy)" :machine="machineOf(row)" :program-name="programs.nameOf" :position="waitingPosition.get(row.id)" :mine="isMine(row)" :busy="busyIds.has(row.id)" :error="rowErrors.get(row.id) ?? null" :primary="primaryAction(row)" :cancellable="true" @open="detail.open(row.id)" @photo="photo.open" @action="rowAction(row, $event)" @opened="rowOpened(row.id)" />
        <li v-if="emptySection === 'waiting'" class="px-1 py-4 text-sm italic text-on-surface-variant">{{ emptyText }}</li>
      </WashQueueSection>

      <WashQueueSection v-if="showReady || emptySection === 'ready'" title="Ready for pickup" subtitle="Dry weight in, wet weight out" collapsible>
        <template v-if="topSection === 'ready'" #action>
          <WashQueuePhotoButton :saving="uploading" :disabled="saving" @click="openDraft" />
        </template>
        <WashQueueRow v-for="row in ready" :key="row.id" :ref="(handle) => bindRow(row.id, handle)" :row="row" :sender="staff.nameOf(row.createdBy)" :machine="machineOf(row)" :program-name="programs.nameOf" :mine="isMine(row)" :busy="busyIds.has(row.id)" :error="rowErrors.get(row.id) ?? null" :primary="primaryAction(row)" :cancellable="true" @open="detail.open(row.id)" @photo="photo.open" @action="rowAction(row, $event)" @opened="rowOpened(row.id)" />
        <li v-if="emptySection === 'ready'" class="px-1 py-4 text-sm italic text-on-surface-variant">{{ emptyText }}</li>
      </WashQueueSection>
    </template>
    <div class="h-12" aria-hidden="true" />

    <WashQueueModeSwitch :mode="mode" @select="changeMode" />

    <WeightPrompt :open="weigh.promptOpen.value" input-id="wash-queue-weight" :title="weighTitle" :description="weighDescription" @submit="weigh.submit" @close="weigh.close" />
    <CameraOverlay :open="weigh.cameraOpen.value" @close="weigh.close" @capture="capture" />
    <CameraOverlay :open="shoot.id.value === 'book'" @close="shoot.close" @capture="captureBook" />
    <WashQueueDetailSheet v-if="detailRow" :open="!activePhoto" :row="detailRow" :sender="staff.nameOf(detailRow.createdBy)" :machine="machineOf(detailRow)" :program-name="programs.nameOf" :product-name="products.nameOf" @photo="photo.open" @close="detail.close" />
    <PhotoViewer v-if="activePhoto" :images="images" :active-id="activePhoto" @change="photo.change" @close="photo.close" />
    <WashQueueBookDialog
      :open="draftOpen && shoot.id.value !== 'book'" :mode="mode" :photo-url="photoUrl" :uploading="uploading" :raw-weight="rawWeight" :weight-error="weightError" :weight-valid="weightValid"
      :machines="pickerMachines" :machine-id="draftMachineId" :tag-code="draftTagCode" :wash-options="draftWashOptions" :programs="programs.active()" :product-name="products.nameOf"
      :error="bookError" :saving="saving" :confirm-disabled="saving || uploading || !photoUrl || !weightValid || !machineChosen || !tagValid || !washOptionsChosen"
      @close="discardDraft" @confirm="submit" @photo="takePhoto" @weight-invalid="showWeightError" @update:raw-weight="updateWeight" @update:machine-id="chooseMachine" @update:tag-code="chooseTag" @update:wash-options="draftWashOptions = $event"
    />
    <ConfirmOverlay :open="Boolean(cancelRow)" title="Cancel this booking?" :description="cancelDescription" cancel-label="Keep booking" confirm-label="Cancel booking" @close="cancelRow = null" @confirm="confirmCancel" />
  </ListPageLayout>
</template>
