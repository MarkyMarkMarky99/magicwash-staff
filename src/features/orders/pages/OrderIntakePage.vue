<script setup lang="ts">
import InlineNotice from '@/shared/components/InlineNotice.vue'
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { useGarmentPhotoUploads } from '@/shared/composables/useGarmentPhotoUploads'
import CameraOverlay from '@/shared/components/CameraOverlay.vue'
import GarmentRegistrationCamera from '@/shared/components/GarmentRegistrationCamera.vue'
import PhotoViewer from '@/shared/components/PhotoViewer.vue'
import ScrollRegion from '@/shared/components/ScrollRegion.vue'
import TagPrintConfirmDialog from '@/shared/components/TagPrintConfirmDialog.vue'
import ConfirmOverlay from '@/shared/layouts/ConfirmOverlay.vue'
import { useScannerGunInput } from '@/shared/composables/useScannerGunInput'
import { useCloseRoute } from '@/shared/navigation/use-close-route'
import { primeFeedbackAudio } from '@/shared/utils/scan-feedback'
import { useCustomerStore } from '@/data/customers/customer.store'
import { useItemsStore } from '@/data/items/items.store'
import type { ItemDto } from '@/data/items/items.service'
import { listIntakeLaundryPhotos } from '@/data/laundry-photos/laundry-photo.service'
import { getWorkOrder } from '@/data/work-orders/work-order.service'
import { addIntakeGarment, approveOrderIntake, cancelOrderIntake, removeIntakeGarment, startOrderIntake, type IntakeApproval } from '@/data/order-intakes/order-intake.service'
import PriceListItemPicker from '@/features/price-list/components/PriceListItemPicker.vue'
import DocumentScannerOverlay from '@/features/orders/components/DocumentScannerOverlay.vue'
import SectionHeader from '@/shared/components/SectionHeader.vue'
import OrderApproveButton from '@/features/orders/components/OrderApproveButton.vue'
import OrderIntakeCaptureMenu from '@/features/orders/components/OrderIntakeCaptureMenu.vue'
import OrderIntakeDetailsSheet from '@/features/orders/components/OrderIntakeDetailsSheet.vue'
import OrderIntakeHeader from '@/features/orders/components/OrderIntakeHeader.vue'
import OrderIntakeItemsPaper from '@/features/orders/components/OrderIntakeItemsPaper.vue'
import OrderIntakePhotosSheet from '@/features/orders/components/OrderIntakePhotosSheet.vue'
import OrderIntakePreviewStack from '@/features/orders/components/OrderIntakePreviewStack.vue'
import OrderIntakeRowSheet from '@/features/orders/components/OrderIntakeRowSheet.vue'
import { useOrderIntakeAi } from '@/features/orders/composables/useOrderIntakeAi'
import { useOrderIntakeDraft } from '@/features/orders/composables/useOrderIntakeDraft'
import { useOrderIntakeGarmentCapture } from '@/features/orders/composables/useOrderIntakeGarmentCapture'
import { useOrderIntakeOverlayRoute } from '@/features/orders/composables/useOrderIntakeOverlayRoute'
import { useOrderIntakeTagPrint } from '@/features/orders/composables/useOrderIntakeTagPrint'
import { useOrderIntakeWrites } from '@/features/orders/composables/useOrderIntakeWrites'
import { classifyIntakeGarments } from '@/features/orders/services/intake-ai.service'
import { restoreOrderIntake } from '@/features/orders/utils/reopen-order-intake'
import {
  orderApproveBlockReason,
  orderIntakeCategories,
  orderIntakePhotoCategories,
  orderIntakeServiceLabel,
  photosOf,
  type OrderIntakeCategory,
  type OrderIntakeDetails,
  type OrderIntakeGarment,
} from '@/features/orders/utils/order-intake-draft'
import { groupOrderIntakeGarments, type OrderIntakeRow } from '@/features/orders/utils/order-intake-items'

defineOptions({ name: 'OrderIntakePage' })

const route = useRoute()
const router = useRouter()
const photoUploads = useGarmentPhotoUploads()
const customerStore = useCustomerStore()
const itemsStore = useItemsStore()
const resumeId = typeof route.params.orderId === 'string' ? route.params.orderId : null
const { close: closeRoute } = useCloseRoute(resumeId
  ? { name: 'order-detail', params: { orderId: resumeId } }
  : { name: 'order-list' })
const { customers, loaded: customersLoaded, error: customersError } = storeToRefs(customerStore)

const { draft, addGarment, removeGarment, setGarmentItem, addPhoto, removePhoto } = useOrderIntakeDraft(
  () => typeof route.params.customerId === 'string' ? route.params.customerId.trim() : '',
)
const intakeOverlay = useOrderIntakeOverlayRoute()

const customer = computed(() => customers.value.find((entry) => entry.customerId === draft.customerId) ?? null)
const customerSub = computed(() => {
  if (!customer.value) return null
  return [customer.value.customerIndex, customer.value.customerType].filter(Boolean).join(' · ')
})
const customerLoading = computed(() => reopening.value || (customer.value === null && !customersLoaded.value && !customersError.value))
const customerProblem = computed(() => {
  if (reopenError.value || reopening.value) return reopenError.value
  if (customer.value) return null
  if (customersError.value) return 'Unable to load the customer'
  return customersLoaded.value ? 'Customer not found' : null
})
const customerIndex = computed(() => customer.value?.customerIndex?.trim() || null)
const tagPrint = useOrderIntakeTagPrint(() => customerIndex.value)

const detailsOpen = ref(false)
const approveNotice = ref<string | null>(null)
const cancelOpen = ref(false)
const approving = ref(false)
const submitted = ref<'PENDING' | 'APPROVED' | null>(null)
const reopening = ref(resumeId !== null)
const reopenError = ref<string | null>(null)
let allowLeave = false
const shownRow = ref<OrderIntakeRow | null>(null)
const viewerRevision = ref(0)
let remountingViewer = false

const details = computed<OrderIntakeDetails>(() => ({
  orderName: draft.orderName,
  note: draft.note,
  serviceType: draft.serviceType,
  receivedDate: draft.receivedDate,
  dueDate: draft.dueDate,
}))
const activeItems = computed(() => itemsStore.items.filter(item => item.active))
const grouped = computed(() => groupOrderIntakeGarments(draft.garments, activeItems.value))
const overlay = computed(() => intakeOverlay.overlay.value)
const overlayKind = computed(() => overlay.value?.kind ?? null)
function headerFields() {
  return {
    receivedDate: draft.receivedDate,
    dueDate: draft.dueDate,
    serviceType: draft.serviceType,
    orderName: draft.orderName.trim() || null,
    note: draft.note.trim() || null,
  }
}

const writes = useOrderIntakeWrites(draft, {
  start: (garment, onOrderStarted) => startOrderIntake({ ...headerFields(), customerId: draft.customerId, garment }, onOrderStarted),
  add: addIntakeGarment,
  remove: removeIntakeGarment,
  cancel: cancelOrderIntake,
})
const intakeLocked = computed(() => reopening.value || reopenError.value !== null || approving.value
  || writes.cancelling.value || submitted.value !== null)
const ai = useOrderIntakeAi(
  () => draft.garments,
  photoUploads.uploads,
  () => !intakeLocked.value && !itemsStore.loading && overlayKind.value !== 'garments'
    && !writes.saving.value && draft.garments.every(garment => garment.writeStatus === 'saved'),
  async (batch, signal) => {
    const results = await classifyIntakeGarments(batch, signal)
    const activeIds = new Set(activeItems.value.map(item => item.id))
    return results.filter(result => result.itemId === null || activeIds.has(result.itemId))
  },
)
const approveReason = computed(() => {
  if (reopening.value) return 'Loading intake'
  if (reopenError.value) return 'Unable to open intake'
  if (writes.cancelling.value) return 'Cancelling order'
  if (submitted.value) return 'Order saved'
  if (approving.value) return 'Approving order'
  return orderApproveBlockReason({
    garments: draft.garments,
    photos: draft.photos,
    rows: grouped.value.rows,
    uploads: photoUploads.uploads,
    aiRunning: ai.running.value,
    writesPending: writes.saving.value,
  })
})
const itemsSubtitle = computed(() => {
  const count = draft.garments.length
  if (count === 0) return 'No garments yet'
  return `${count} ${count === 1 ? 'garment' : 'garments'}`
})
const allPhotos = computed(() => draft.photos)
const counts = computed(() => Object.fromEntries(
  orderIntakeCategories.map((category) => [
    category.key,
    category.key === 'garments' ? draft.garments.length : photosOf(draft.photos, category.key).length,
  ]),
) as Record<OrderIntakeCategory, number>)
const sheetPhotos = computed(() => orderIntakePhotoCategories.flatMap((category) => photosOf(allPhotos.value, category.key)))
const rowOverlayKey = computed(() => (overlay.value?.kind === 'row' ? overlay.value.key : null))
const returnedRowTag = ref<string | null>(null)
const openRowEntry = computed(() => {
  if (rowOverlayKey.value === null) return null
  return grouped.value.rows.find(row => row.key === rowOverlayKey.value)
    ?? grouped.value.rows.find(row => row.garments.some(garment => garment.tag === returnedRowTag.value)) ?? null
})
const viewedPhoto = computed(() => {
  const current = overlay.value
  return current?.kind === 'view' ? allPhotos.value.find((photo) => photo.id === current.id) ?? null : null
})
const viewerImages = computed(() => sheetPhotos.value.map((photo, index) => ({
  id: photo.id,
  src: photo.previewUrl,
  alt: `${orderIntakePhotoCategories.find((category) => category.key === photo.category)?.name ?? 'Photo'} photo ${index + 1}`,
})))
const cameraOpen = computed(() => overlayKind.value === 'belonging')
const garmentCameraOpen = computed(() => overlayKind.value === 'garments')

const capture = useOrderIntakeGarmentCapture(
  () => new Set(draft.garments.map((garment) => garment.tag)),
  (tag, file) => { if (!intakeLocked.value) photoUploads.start(addGarment(tag, file), file) },
)

useScannerGunInput(capture.acceptTag, garmentCameraOpen, { staffCards: 'skip' })

watch(garmentCameraOpen, (open) => {
  if (!open) {
    capture.reset()
    ai.request()
  }
})

watch(() => draft.garments.filter(garment => garment.writeStatus === 'waiting'
  && photoUploads.uploads[garment.id]?.status === 'done'), (ready) => {
  if (intakeLocked.value) return
  for (const garment of ready) saveGarment(garment.id)
})

function saveGarment(id: string, retry = false): void {
  if (intakeLocked.value) return
  const garment = draft.garments.find(entry => entry.id === id)
  const upload = photoUploads.uploads[id]
  if (upload?.status === 'failed') photoUploads.retry(id)
  if (garment && upload?.status === 'done' && upload.url) {
    photoUploads.retain(id)
    void writes.save(garment, upload.url, retry)
  }
}

function discardGarment(garment: OrderIntakeGarment): void {
  if (intakeLocked.value) return
  void writes.remove(garment, () => {
    if (garment.imageUrl) photoUploads.forget(garment.id)
    else photoUploads.remove(garment.id)
    removeGarment(garment)
  })
}

watch(openRowEntry, (entry) => { if (entry) shownRow.value = entry }, { immediate: true })

watch(grouped, () => {
  if (rowOverlayKey.value !== null && openRowEntry.value === null) intakeOverlay.close()
})

function applyDetails(next: OrderIntakeDetails): void {
  draft.orderName = next.orderName
  draft.note = next.note
  draft.serviceType = next.serviceType
  draft.receivedDate = next.receivedDate
  draft.dueDate = next.dueDate
  detailsOpen.value = false
}

function openCapture(category: OrderIntakeCategory): void {
  if (category === 'garments') void primeFeedbackAudio()
  intakeOverlay.open({ kind: category })
}

function onDocumentCapture(file: File): void {
  photoUploads.start(addPhoto('document', file), file)
  intakeOverlay.close()
}

function onCameraCapture(file: File): void {
  photoUploads.start(addPhoto('belonging', file), file)
}

function openRow(key: string): void {
  returnedRowTag.value = null
  intakeOverlay.open({ kind: 'row', key })
}

function pickType(tag: string): void {
  returnedRowTag.value = tag
  intakeOverlay.open({ kind: 'pick', tag })
}

function selectItemType(item: ItemDto): void {
  const current = overlay.value
  if (current?.kind === 'pick') setGarmentItem(current.tag, item.id)
  intakeOverlay.close()
}

function openViewer(id: string): void {
  if (photoUploads.uploads[id]?.status === 'failed') {
    photoUploads.retry(id)
    return
  }
  if (photoUploads.uploads[id]?.status !== 'done') return
  intakeOverlay.open({ kind: 'view', id })
}

function leaveViewer(): void {
  intakeOverlay.open({ kind: 'photos' })
}

function onViewerClose(): void {
  if (remountingViewer || overlayKind.value !== 'view') return
  leaveViewer()
}

function removeViewedPhoto(id: string): void {
  // Remounting the viewer destroys the old PhotoSwipe, which emits close; that close is not the user's.
  remountingViewer = true
  photoUploads.remove(id)
  removePhoto(id)
  viewerRevision.value += 1
  leaveViewer()
  void nextTick(() => { remountingViewer = false })
}

async function approveOrder(): Promise<void> {
  if (approveReason.value !== null || !draft.orderId) return
  const orderId = draft.orderId
  const payload: IntakeApproval = {
    ...headerFields(),
    items: grouped.value.rows.flatMap(row => row.itemId ? [{ itemId: row.itemId, tags: row.garments.map(garment => garment.tag) }] : []),
    images: draft.photos.flatMap(photo => {
      const imageUrl = photoUploads.uploads[photo.id]?.url
      return imageUrl ? [{ imageType: photo.category === 'document' ? 'DOCUMENT' : 'BELONGING', imageUrl }] : []
    }),
  }
  approving.value = true
  approveNotice.value = null
  try {
    // Retain files even if the response is lost after the server writes OrderImages.
    for (const photo of draft.photos) photoUploads.retain(photo.id)
    const result = await approveOrderIntake(orderId, payload)
    submitted.value = result.status
    if (result.status === 'APPROVED' && result.failed.length === 0) {
      allowLeave = true
      await router.replace({ name: 'order-detail', params: { orderId } })
    } else {
      const failed = result.failed.length > 0 ? ` Could not save ${result.failed.join(', ')}.` : ''
      approveNotice.value = `Order ${orderId} saved as ${result.status}.${failed} Open the order to finish.`
    }
  } catch (error) {
    approveNotice.value = error instanceof Error ? error.message : 'Unable to approve order'
  } finally {
    approving.value = false
  }
}

function confirmCancel(): void {
  if (approving.value || reopening.value || submitted.value === 'APPROVED') return
  cancelOpen.value = false
  void writes.cancel(() => {
    allowLeave = true
    closeRoute()
  }).finally(() => {
    // An upload may have completed while the cancellation request was in flight.
    if (!allowLeave) {
      for (const garment of draft.garments) {
        if (garment.writeStatus === 'waiting') saveGarment(garment.id)
      }
    }
  })
}

onBeforeRouteLeave(() => {
  if (allowLeave) return true
  if (approving.value || writes.cancelling.value || writes.saving.value
    || draft.garments.some(garment => photoUploads.uploads[garment.id]?.status === 'uploading')) {
    writes.notice.value = 'Wait for the current photo uploads and order writes to finish.'
    return false
  }
  return true
})

onScopeDispose(() => { photoUploads.discardAll() })

onMounted(async () => {
  intakeOverlay.clear()
  void customerStore.loadCustomers()
  void itemsStore.load()
  if (!resumeId) return
  try {
    const [order, photos] = await Promise.all([getWorkOrder(resumeId, { requireFresh: true }), listIntakeLaundryPhotos(resumeId)])
    restoreOrderIntake(draft, order, photos)
  } catch (error) {
    reopenError.value = error instanceof Error ? error.message : 'Unable to open intake'
  } finally {
    reopening.value = false
  }
})
</script>

<template>
  <div class="relative flex h-full w-full flex-col overflow-hidden bg-surface font-body text-on-surface">
    <ScrollRegion>
      <OrderIntakeHeader
        :customer-name="customer?.customerName ?? null"
        :customer-sub="customerSub"
        :loading="customerLoading"
        :problem="customerProblem"
        :order-name="draft.orderName"
        :note="draft.note"
        :service-label="orderIntakeServiceLabel(draft.serviceType)"
        :received-date="draft.receivedDate"
        :due-date="draft.dueDate"
        :print-disabled="tagPrint.printing.value || !customerIndex"
        @close="closeRoute"
        @edit="!intakeLocked && (detailsOpen = true)"
        @print-tags="tagPrint.show"
        @cancel-order="!reopening && !reopenError && submitted !== 'APPROVED' && (cancelOpen = true)"
      />

      <div class="relative z-[1] -mt-4 rounded-t-2xl bg-surface px-4 pb-32 pt-4">
        <!-- Its own layer so the capture menu opens over the Items paper below it. -->
        <div class="relative z-[2]">
          <SectionHeader title="Items" :subtitle="itemsSubtitle">
            <template #action>
              <OrderIntakePreviewStack :photos="allPhotos" :uploads="photoUploads.uploads" @view="openViewer" @open="intakeOverlay.open({ kind: 'photos' })" />
              <OrderIntakeCaptureMenu v-if="!intakeLocked" :counts="counts" @select="openCapture" />
            </template>
          </SectionHeader>
        </div>
        <InlineNotice v-if="tagPrint.notice.value" :tone="tagPrint.notice.value.tone" size="sm" dismissible class="mb-3" @dismiss="tagPrint.dismissNotice">{{ tagPrint.notice.value.message }}</InlineNotice>
        <InlineNotice v-if="writes.notice.value" tone="warning" size="sm" dismissible class="mb-3" @dismiss="writes.notice.value = null">{{ writes.notice.value }}</InlineNotice>
        <InlineNotice v-if="approveNotice" tone="warning" size="sm" dismissible class="mb-3" @dismiss="approveNotice = null">
          {{ approveNotice }}
          <RouterLink v-if="submitted && draft.orderId" :to="{ name: 'order-detail', params: { orderId: draft.orderId } }" class="font-semibold underline">Open order</RouterLink>
        </InlineNotice>
        <InlineNotice v-if="ai.running.value" tone="info" icon="progress_activity" class="mb-3">
          AI is analysing {{ ai.photoCount.value }} {{ ai.photoCount.value === 1 ? 'photo' : 'photos' }} · {{ ai.elapsedLabel.value }}
        </InlineNotice>
        <InlineNotice v-if="ai.notice.value" tone="warning" icon="warning" dismissible class="mb-3" @dismiss="ai.dismissNotice">{{ ai.notice.value }}</InlineNotice>
        <button v-if="ai.hasUncategorized.value" type="button" class="mb-3 rounded-full border border-outline px-3 py-1.5 text-sm font-semibold text-primary disabled:opacity-50" :disabled="!ai.canRequest.value" @click="ai.request(true)">Analyse again</button>
        <OrderIntakeItemsPaper :rows="grouped.rows" :total="grouped.total" @select="openRow" />
      </div>
    </ScrollRegion>

    <OrderApproveButton class="absolute bottom-6 right-6 z-40" :saving="approving" :disabled="approveReason !== null" :reason="approveReason" @approve="approveOrder" />

    <OrderIntakeDetailsSheet
      :open="detailsOpen"
      :customer-name="customer?.customerName ?? null"
      :customer-sub="customerSub"
      :details="details"
      @close="detailsOpen = false"
      @apply="applyDetails"
    />
    <OrderIntakePhotosSheet :open="overlayKind === 'photos'" :photos="allPhotos" :uploads="photoUploads.uploads" @close="intakeOverlay.close" @view="openViewer" />
    <OrderIntakeRowSheet
      :open="openRowEntry !== null"
      :title="shownRow?.name ?? ''"
      :garments="shownRow?.garments ?? []"
      :uploads="photoUploads.uploads"
      :locked="intakeLocked"
      @close="intakeOverlay.close"
      @pick="pickType"
      @retry="saveGarment($event, true)"
      @remove="discardGarment"
    />
    <PriceListItemPicker
      selection-mode="item"
      :open="overlayKind === 'pick'"
      :detail="customer?.customerName ?? ''"
      :items="activeItems"
      :loading="itemsStore.loading"
      :error="itemsStore.error"
      :truncated="itemsStore.truncated"
      @close="intakeOverlay.close"
      @retry="itemsStore.load"
      @select="selectItemType"
    />
    <GarmentRegistrationCamera
      :open="garmentCameraOpen"
      :tag="capture.tag.value"
      :has-photo="capture.photo.value !== null"
      :registered-count="draft.garments.length"
      :pending-count="0"
      :tag-checking="false"
      :warning="capture.warning.value"
      :errors="[]"
      :load-error="null"
      item-label="garments"
      :reset-version="capture.resetVersion.value"
      @close="intakeOverlay.close"
      @tag="capture.acceptTag"
      @photo="capture.setPhoto"
      @redo-tag="capture.clearTag"
    />
    <TagPrintConfirmDialog :open="tagPrint.open.value" :total-count="1" :printing="tagPrint.printing.value" @close="tagPrint.close" @confirm="tagPrint.print" />
    <ConfirmOverlay :open="cancelOpen" title="Cancel this order?" cancel-label="Keep order" confirm-label="Cancel order" :confirm-disabled="approving || writes.cancelling.value" @close="cancelOpen = false" @confirm="confirmCancel" />
    <DocumentScannerOverlay :open="overlayKind === 'document'" @close="intakeOverlay.close" @capture="onDocumentCapture" />
    <CameraOverlay :open="cameraOpen" @close="intakeOverlay.close" @capture="onCameraCapture" />
    <PhotoViewer :key="viewerRevision" :images="viewerImages" :active-id="viewedPhoto?.id ?? null" @change="openViewer" @close="onViewerClose">
      <template #footer="{ image }">
        <div class="flex gap-3">
          <button type="button" class="inline-flex h-12 items-center gap-1.5 rounded-full bg-error px-6 text-sm font-bold text-on-error" @click="removeViewedPhoto(image.id)">
            <span class="material-symbols-outlined text-[20px]" aria-hidden="true">delete</span>Remove
          </button>
        </div>
      </template>
    </PhotoViewer>
  </div>
</template>
