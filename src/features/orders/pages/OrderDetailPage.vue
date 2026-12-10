<script setup lang="ts">
import { serviceTypeLabel } from '@/shared/utils/service-type-labels'
import { computed, onActivated, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import type { z } from 'zod'
import { orderItemCreateSchema } from '@contracts/order-items/order-item-api.schema'
import { useRoute, useRouter } from 'vue-router'
import AppLayout from '@/shared/layouts/AppLayout.vue'
import PhotoViewer, { type PhotoViewerImage } from '@/shared/components/PhotoViewer.vue'
import ListContainer from '@/shared/components/ListContainer.vue'
import ScrollRegion from '@/shared/components/ScrollRegion.vue'
import { formatSheetDate, normalizeSheetDate, sheetDateDaysBetween, todaySheetDate } from '@/shared/utils/sheet-date'
import OrderItemForm from '@/features/orders/components/OrderItemForm.vue'
import PriceListItemPicker from '@/features/price-list/components/PriceListItemPicker.vue'
import OrderItemRow from '@/features/orders/components/OrderItemRow.vue'
import OrderItemsMenu from '@/features/orders/components/OrderItemsMenu.vue'
import OrderTagPrintAction from '@/features/orders/components/OrderTagPrintAction.vue'
import TagPrintConfirmDialog from '@/shared/components/TagPrintConfirmDialog.vue'
import CameraOverlay from '@/shared/components/CameraOverlay.vue'
import DocumentScannerOverlay from '@/features/orders/components/DocumentScannerOverlay.vue'
import OrderFinishClosing from '../components/OrderFinishClosing.vue'
import { useCan } from '@/data/auth/use-can'
import OrderApproveButton from '../components/OrderApproveButton.vue'
import OrderImageSection from '@/features/orders/components/OrderImageSection.vue'
import { useOrderImageStore } from '@/features/orders/stores/order-image.store'
import { createLaundryPhoto, listLaundryPhotoTagIds, listLaundryPhotos, uploadLaundryPhoto, type GalleryPhoto } from '@/data/laundry-photos/laundry-photo.service'
import GarmentRegistrationCamera from '@/shared/components/GarmentRegistrationCamera.vue'
import { canSaveGarment, isDuplicateGarmentTag, validGarmentTag } from '@/shared/utils/garment-registration'
import WeightPrompt from '@/shared/components/WeightPrompt.vue'
import { useOrderOverlayRoute } from '@/features/orders/composables/use-order-overlay-route'
import { imageTypeToOverlay, overlayToImageType, readOrderImageItemCount, readOrderImageWeight, readRegistrationItemId } from '@/features/orders/composables/use-order-overlay-route'
import { getOrderImageTypeLabel, type OrderImageType } from '@/features/orders/order-image-labels'
import { presentationFor } from '@/features/orders/order-status-presentation'
import BaseBadge from '@/shared/components/BaseBadge.vue'
import { useOrderStore } from '@/features/orders/stores/order.store'
import { orderQuantityMismatch } from '@/features/orders/order-quantity-mismatch'
import { orderTotalWeightKg } from '@/features/orders/order-total-weight'
import { useWorkOrderStore } from '@/data/work-orders/work-order.store'
import { useCustomerStore } from '@/data/customers/customer.store'
import { useItemsStore } from '@/data/items/items.store'
import type { ItemDto } from '@/data/items/items.service'
import { currentActor } from '@/shared/config/actor'
import { feedback, primeFeedbackAudio } from '@/shared/utils/scan-feedback'
import { createLaundryTagPrintRequest, printLaundryTags } from '@/data/laundry-tag-prints/laundry-tag-print.service'
import { ApiError } from '@/shared/api/api-client'
import { priceListItemCreateRoute } from '@/shared/navigation/form-routes'
import { canContinueIntake } from '@/features/orders/utils/reopen-order-intake'
import { useOrderPhotoAi } from '@/features/orders/composables/useOrderPhotoAi'

const itemPayloadSchema = orderItemCreateSchema.omit({ orderId: true, createdBy: true })
const route = useRoute()
const router = useRouter()
const can = useCan()
const orderStore = useOrderStore()
const workOrderStore = useWorkOrderStore()
const customerStore = useCustomerStore()
const itemsStore = useItemsStore()
const orderImageStore = useOrderImageStore()
const { customers } = storeToRefs(customerStore)
const { currentOrder, detailLoading, detailError } = storeToRefs(workOrderStore)
const { itemSubmittingOrderId, itemError, itemErrorOrderId } = storeToRefs(orderStore)
const { images, imagesLoading, imagesError, uploadingCount, uploadError } = storeToRefs(orderImageStore)
const totalWeightKg = computed(() => orderTotalWeightKg(images.value))
const orderId = computed(() => String(route.params.orderId ?? ''))
const orderOverlay = reactive(useOrderOverlayRoute())
const selectedPriceListItem = ref<ItemDto | null>(null)
const PHOTO_QUERY_KEY = 'photo'
const viewerImages = computed<PhotoViewerImage[]>(() => images.value.flatMap(image => /^https?:\/\//i.test(image.imagePath ?? '')
  ? [{ id: image.orderImageId, src: image.imagePath as string, alt: getOrderImageTypeLabel(image.imageType) }]
  : []))
const activePhotoId = computed(() => {
  const value = route.query[PHOTO_QUERY_KEY]
  const id = Array.isArray(value) ? value[0] : value
  return typeof id === 'string' && viewerImages.value.some(image => image.id === id) ? id : null
})
let pushedPhotoViewer = false
const savingItemOrderId = ref<string | null>(null)
const tagPrinting = ref(false)
const tagPrintSuccess = ref<string | null>(null)
const tagPrintError = ref<string | null>(null)
const tagPrintConfirmOpen = ref(false)
const orderApprovalNotice = ref<{ message: string, success: boolean } | null>(null)
const laundryPhotos = ref<GalleryPhoto[]>([])
const photoCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const photo of laundryPhotos.value) {
    if (photo.orderItemId) counts.set(photo.orderItemId, (counts.get(photo.orderItemId) ?? 0) + 1)
  }
  return counts
})
const quantityMismatch = computed(() => currentOrder.value === null || orderQuantityMismatch(currentOrder.value.quantity, currentOrder.value.items))
let weightCaptureSubmitted = false
const reassigning = ref(false)
const reassignError = ref<string | null>(null)
const approving = ref(false)
const approvalError = ref<string | null>(null)
const canApprove = computed(() => currentOrder.value !== null && currentOrder.value.status !== null && ['PENDING', 'RECEIVED', 'SUBMITTED'].includes(currentOrder.value.status))
const continueIntake = computed(() => {
  const order = currentOrder.value
  return order && order.orderId === orderId.value && !detailLoading.value && !detailError.value && canContinueIntake(order)
})
let photoLoadSequence = 0
const photoAi = useOrderPhotoAi(
  () => currentOrder.value && currentOrder.value.orderId === orderId.value
    ? { orderId: currentOrder.value.orderId, lines: currentOrder.value.items.map(item => ({ orderItemId: item.orderItemId, itemId: item.itemId })) }
    : null,
  () => laundryPhotos.value,
  async () => { if (itemsStore.items.length === 0) await itemsStore.load(); return itemsStore.items },
  async (id) => {
    await Promise.all([workOrderStore.loadDetail(id), refreshLaundryPhotos(id)])
    if (orderId.value === id) await reassignQuantities()
  },
)

async function refreshLaundryPhotos(id: string): Promise<void> {
  const sequence = ++photoLoadSequence
  try {
    const photos = await listLaundryPhotos(id, fresh => {
      if (sequence === photoLoadSequence && id === orderId.value) laundryPhotos.value = fresh
    })
    if (sequence === photoLoadSequence && id === orderId.value) laundryPhotos.value = photos
  } catch {
    if (sequence === photoLoadSequence && id === orderId.value) laundryPhotos.value = []
  }
}

async function reassignQuantities(): Promise<void> {
  const order = currentOrder.value
  if (!order || reassigning.value) return
  const items = order.items.flatMap(item => {
    const quantity = photoCounts.value.get(item.orderItemId) ?? 0
    return item.orderItemId && quantity > 0 && quantity !== item.quantity ? [{ orderItemId: item.orderItemId, quantity }] : []
  })
  if (items.length === 0) return
  reassigning.value = true
  reassignError.value = null
  try {
    await orderStore.reassignQuantities({ items, updatedBy: currentActor() })
    if (orderId.value === order.orderId) await workOrderStore.loadDetail(order.orderId)
  } catch (reason) {
    if (orderId.value === order.orderId) reassignError.value = reason instanceof Error ? reason.message : 'Unable to reassign quantities'
  } finally {
    reassigning.value = false
  }
}

async function approveOrder(): Promise<void> {
  const order = currentOrder.value
  if (!order || !canApprove.value || quantityMismatch.value || approving.value) return
  approving.value = true
  approvalError.value = null
  try {
    const updated = await workOrderStore.update(order.orderId, { status: 'APPROVED' })
    if (orderId.value !== order.orderId) return
    const tickets = updated.ticketProvisioning
    const result = tickets.failure
      ? tickets.failure.certainty === 'unknown'
        ? 'Ticket creation could not be confirmed. Check tickets before retrying.'
        : 'Ticket creation failed.'
      : 'Ticket creation completed.'
    orderApprovalNotice.value = {
      message: `Order saved. ${tickets.ticketsCreated} tickets created. ${result}${tickets.scoreFailed > 0 ? ` Tagging score not saved for ${tickets.scoreFailed} tags. Tell an admin.` : ''}`,
      success: !tickets.failure && tickets.scoreFailed === 0,
    }
    await workOrderStore.loadDetail(order.orderId)
  } catch (reason) {
    if (orderId.value === order.orderId) approvalError.value = reason instanceof Error ? reason.message : 'Unable to approve order'
  } finally {
    approving.value = false
  }
}
const registrationItemId = computed(() => readRegistrationItemId(route.query))
const isRegistrationOpen = computed(() => orderOverlay.activeOverlay === 'register-garment')
const registrationItem = computed(() => currentOrder.value?.orderId === orderId.value
  ? currentOrder.value.items.find(item => item.orderItemId === registrationItemId.value) ?? null
  : null)
const registrationUnassigned = computed(() => isRegistrationOpen.value && registrationItemId.value === null)
const registrationReady = computed(() => registrationItem.value !== null || registrationUnassigned.value)
const registrationLabel = computed(() => registrationItem.value?.description || (registrationUnassigned.value ? 'garments (no item)' : 'Garment'))
const registrationTag = ref<string | null>(null)
const registrationPhoto = ref<File | null>(null)
const registrationWarning = ref<string | null>(null)
const registrationErrors = ref<string[]>([])
const registrationLoadError = ref<string | null>(null)
const registrationTagsReady = ref(false)
const existingRegistrationTags = ref(new Set<string>())
const sessionRegistrationTags = ref(new Set<string>())
const pendingRegistrationTags = ref(new Set<string>())
const registrationCount = ref(0)
const registrationLoading = ref(false)
const registrationResetVersion = ref(0)
const registrationCanSave = computed(() =>
  isRegistrationOpen.value && registrationReady.value && registrationTagsReady.value && !registrationLoading.value && canSaveGarment(
    registrationTag.value, registrationPhoto.value,
    existingRegistrationTags.value, sessionRegistrationTags.value,
  ),
)
let registrationLoadSequence = 0
let registrationWarningTimer: number | null = null

function setRegistrationWarning(message: string | null): void {
  if (registrationWarningTimer !== null) window.clearTimeout(registrationWarningTimer)
  registrationWarningTimer = null
  registrationWarning.value = message
  if (message === null) return
  registrationWarningTimer = window.setTimeout(() => {
    registrationWarning.value = null
    registrationWarningTimer = null
  }, 3000)
}

function consumeOrderApprovalNotice(): void {
  const state = window.history.state
  if (!state || !Object.hasOwn(state, 'orderApprovalNotice')) return
  const notice: unknown = state.orderApprovalNotice
  const nextState = { ...state }
  delete nextState.orderApprovalNotice
  window.history.replaceState(nextState, '')
  if (!notice || typeof notice !== 'object') return
  if (!('orderId' in notice) || notice.orderId !== orderId.value) return
  if (!('message' in notice) || typeof notice.message !== 'string') return
  if (!('success' in notice) || typeof notice.success !== 'boolean') return
  orderApprovalNotice.value = { message: notice.message, success: notice.success }
}

onActivated(consumeOrderApprovalNotice)
onActivated(() => { if (orderId.value) void refreshLaundryPhotos(orderId.value) })
watch(orderId, () => { orderApprovalNotice.value = null })
let itemFlowSequence = 0
const customersById = computed(() => new Map(
  customers.value.map((customer) => [customer.customerId, customer]),
))
const currentCustomerName = computed(() => {
  const customerId = currentOrder.value?.customerId ?? ''
  const customerName = customersById.value.get(customerId)?.customerName
  return customerName?.trim() ? customerName : customerId
})
const currentCustomerIndex = computed(() =>
  customersById.value.get(currentOrder.value?.customerId ?? '')?.customerIndex ?? null,
)
const canRegisterPhotos = computed(() => ['PENDING', 'RECEIVED', 'SUBMITTED'].includes(currentOrder.value?.status ?? ''))
const tagCount = computed(() => {
  const quantity = currentOrder.value?.quantity
  if (quantity === null || quantity === undefined || !Number.isInteger(quantity) || quantity < 1) return null
  return Math.min(quantity, 999)
})
const canPrintTags = computed(() =>
  !detailLoading.value && Boolean(currentCustomerIndex.value?.trim()) && tagCount.value !== null,
)
const pickerItems = computed(() => itemsStore.items)
const isPriceListPickerOpen = computed(() => orderOverlay.isItemOpen && selectedPriceListItem.value === null)
const isItemFormOpen = computed(() => orderOverlay.isItemOpen && selectedPriceListItem.value !== null)
const pickerError = computed(() => detailError.value ?? itemsStore.error)
const captureImageType = computed<OrderImageType | null>(() => {
  const overlay = orderOverlay.activeOverlay
  if (overlay === null || overlay === 'item' || overlay === 'register-garment') return null
  return overlayToImageType[overlay]
})
const captureWeight = computed<number | null>(() => {
  if (captureImageType.value !== 'WEIGHT') return null
  return readOrderImageWeight(route.query)
})
const isWeightPromptOpen = computed<boolean>(() => captureImageType.value === 'WEIGHT' && captureWeight.value === null)
const isCameraOpen = computed<boolean>(() => captureImageType.value !== null && !isWeightPromptOpen.value)
// Only DOCUMENT gets the scanner; WEIGHT and BELONGING keep the shared camera. Only one
// of the two overlays may ever be open — the other gets :open="false" so its own camera
// stream actually stops rather than merely being hidden.
const isDocumentScannerOpen = computed<boolean>(() => isCameraOpen.value && captureImageType.value === 'DOCUMENT')
const isSimpleCameraOpen = computed<boolean>(() => isCameraOpen.value && captureImageType.value !== 'DOCUMENT')
const laundryWindow = computed(() => {
  const order = currentOrder.value
  if (!order) return null
  const start = normalizeSheetDate(order.receivedDate)
  const end = normalizeSheetDate(order.dueDate)
  if (!start || !end) return null
  const span = sheetDateDaysBetween(end, start)
  if (span === null || span <= 0) return null
  const today = todaySheetDate()
  const remaining = sheetDateDaysBetween(end, today)
  const elapsed = sheetDateDaysBetween(today, start)
  if (remaining === null || elapsed === null) return null
  const percent = Math.min(100, Math.max(0, (elapsed / span) * 100))
  return { span, remaining, percent }
})
const itemSubmitting = computed(() => itemSubmittingOrderId.value === orderId.value || savingItemOrderId.value === orderId.value)
const currentItemError = computed(() => itemErrorOrderId.value === orderId.value ? itemError.value : null)
watch(orderId, (id) => {
  photoLoadSequence += 1
  photoAi.cancel()
  laundryPhotos.value = []
  reassignError.value = null
  approvalError.value = null
  registrationLoadSequence += 1
  resetRegistration()
  existingRegistrationTags.value = new Set()
  sessionRegistrationTags.value = new Set()
  pendingRegistrationTags.value = new Set()
  registrationCount.value = 0
  registrationErrors.value = []
  registrationLoadError.value = null
  registrationTagsReady.value = false
  registrationLoading.value = false
  tagPrintSuccess.value = null
  tagPrintError.value = null
  tagPrintConfirmOpen.value = false
  if (id) {
    void workOrderStore.loadDetail(id)
    void orderImageStore.loadImages(id)
    void refreshLaundryPhotos(id)
    void loadRegistrationTags(id)
    return
  }
  workOrderStore.clearDetail()
  orderImageStore.clearImages()
}, { immediate: true })

watch(isRegistrationOpen, open => {
  if (!open) resetRegistration()
}, { immediate: true })

onBeforeUnmount(() => {
  photoLoadSequence += 1
  registrationLoadSequence += 1
  clearRegistrationPhoto()
  setRegistrationWarning(null)
})

function clearRegistrationPhoto(): void {
  registrationPhoto.value = null
}

function resetRegistration(): void {
  registrationTag.value = null
  clearRegistrationPhoto()
  setRegistrationWarning(null)
  registrationResetVersion.value += 1
}

function mergeRegistrationTags(tags: ReadonlySet<string>): void {
  const merged = new Set(existingRegistrationTags.value)
  for (const tag of tags) merged.add(tag)
  existingRegistrationTags.value = merged
  const pendingTag = registrationTag.value
  if (pendingTag && isDuplicateGarmentTag(pendingTag, merged, sessionRegistrationTags.value)) {
    resetRegistration()
    setRegistrationWarning(`Tag ${pendingTag} is already registered. Use another tag`)
    feedback('failure')
  }
}

async function loadRegistrationTags(id: string): Promise<void> {
  const sequence = ++registrationLoadSequence
  registrationLoading.value = true
  registrationLoadError.value = null
  registrationTagsReady.value = false
  try {
    const tags = await listLaundryPhotoTagIds(id, freshTags => {
      if (sequence === registrationLoadSequence && id === orderId.value) mergeRegistrationTags(freshTags)
    })
    if (sequence === registrationLoadSequence && id === orderId.value) {
      const pendingTag = registrationTag.value
      mergeRegistrationTags(tags)
      if (pendingTag && registrationTag.value === pendingTag) feedback('success')
      registrationTagsReady.value = true
    }
  } catch {
    if (sequence === registrationLoadSequence) registrationLoadError.value = 'Could not load existing tags. Try again'
  } finally {
    if (sequence === registrationLoadSequence) registrationLoading.value = false
  }
}

function openRegistration(orderItemId: string): void {
  if (!orderId.value || !orderItemId) return
  void primeFeedbackAudio()
  orderOverlay.open('register-garment', orderItemId)
}

function openUnassignedRegistration(): void {
  if (!orderId.value) return
  void primeFeedbackAudio()
  orderOverlay.open('register-garment')
}

function acceptRegistrationTag(value: string): void {
  if (!registrationReady.value) return
  const tag = validGarmentTag(value)
  if (!tag) {
    setRegistrationWarning('Tag ID must be 8 letters or digits')
    feedback('failure')
    return
  }
  if (registrationTagsReady.value && isDuplicateGarmentTag(tag, existingRegistrationTags.value, sessionRegistrationTags.value)) {
    resetRegistration()
    setRegistrationWarning(`Tag ${tag} is already registered. Use another tag`)
    feedback('failure')
    return
  }
  setRegistrationWarning(null)
  if (registrationTagsReady.value) feedback('success')
  registrationTag.value = tag
}

function setRegistrationPhoto(file: File): void {
  clearRegistrationPhoto()
  registrationPhoto.value = file
  setRegistrationWarning(null)
}

function saveRegistration(): void {
  if (!registrationCanSave.value || !registrationTag.value || !registrationPhoto.value) return
  const tag = registrationTag.value
  const file = registrationPhoto.value
  const targetOrderId = orderId.value
  const targetOrderItemId = registrationItemId.value
  const actor = currentActor(Array.isArray(route.query.by) ? route.query.by[0] : route.query.by)
  sessionRegistrationTags.value.add(tag)
  pendingRegistrationTags.value.add(tag)
  resetRegistration()
  void uploadLaundryPhoto(file)
    .then(imageUrl => createLaundryPhoto({
      orderId: targetOrderId,
      orderItemId: targetOrderItemId,
      itemId: tag,
      createdBy: actor,
      imageUrl,
    }))
    .then(() => {
      if (orderId.value === targetOrderId) {
        pendingRegistrationTags.value.delete(tag)
        existingRegistrationTags.value.add(tag)
        registrationCount.value += 1
        void refreshLaundryPhotos(targetOrderId)
      }
    })
    .catch((reason: unknown) => {
      if (orderId.value === targetOrderId) {
        pendingRegistrationTags.value.delete(tag)
        sessionRegistrationTags.value.delete(tag)
        registrationErrors.value.push(reason instanceof ApiError && reason.status === 403
          ? `Could not save tag ${tag}: ${reason.message}`
          : `Could not upload tag ${tag}. Try again`)
      }
    })
}

watch(registrationCanSave, ready => {
  if (ready) saveRegistration()
}, { flush: 'sync' })

watch([canPrintTags, tagPrinting], ([canPrint, printing]) => {
  if (!canPrint && !printing) tagPrintConfirmOpen.value = false
})
watch([() => orderOverlay.isItemOpen, orderId], ([isOpen]) => {
  itemFlowSequence += 1
  selectedPriceListItem.value = null
  if (isOpen) void itemsStore.load()
}, { immediate: true })

function submitWeight(weight: number, itemCount: number | null): void {
  weightCaptureSubmitted = false
  orderOverlay.setWeight(weight, itemCount)
}

function openCapture(imageType: OrderImageType): void {
  orderOverlay.open(imageTypeToOverlay[imageType])
}

function openImagePreview(orderImageId: string): void {
  pushedPhotoViewer = true
  void router.push({ query: { ...route.query, [PHOTO_QUERY_KEY]: orderImageId } })
}

function changePhoto(orderImageId: string): void {
  void router.replace({ query: { ...route.query, [PHOTO_QUERY_KEY]: orderImageId } })
}

function closePhotoViewer(): void {
  if (route.query[PHOTO_QUERY_KEY] === undefined) return
  if (pushedPhotoViewer) {
    pushedPhotoViewer = false
    router.back()
    return
  }
  const query = { ...route.query }
  delete query[PHOTO_QUERY_KEY]
  void router.replace({ query })
}

function openItemOverlay(): void {
  orderOverlay.open('item')
}

function openOrderGallery(): void {
  if (!orderId.value) return
  void router.push(`/gallery/BEF-${orderId.value}`)
}

function openPhotoLibrary(): void {
  if (!orderId.value) return
  void router.push({ name: 'order-photo-library', params: { orderId: orderId.value } })
}

function openTagPrintConfirm(): void {
  if (!canPrintTags.value || tagPrinting.value) return
  tagPrintSuccess.value = null
  tagPrintError.value = null
  tagPrintConfirmOpen.value = true
}

function closeTagPrintConfirm(): void {
  if (!tagPrinting.value) tagPrintConfirmOpen.value = false
}

async function handlePrintTags(totalCount: number): Promise<void> {
  const order = currentOrder.value
  const customerIndex = currentCustomerIndex.value
  if (!order || !customerIndex || !canPrintTags.value || tagPrinting.value) return
  const printedOrderId = order.orderId
  tagPrinting.value = true
  tagPrintSuccess.value = null
  tagPrintError.value = null

  try {
    const request = createLaundryTagPrintRequest(customerIndex, totalCount)
    const result = await printLaundryTags(request)
    if (orderId.value === printedOrderId) {
      tagPrintConfirmOpen.value = false
      tagPrintSuccess.value = 'ส่งแท็ก ' + result.totalCount + ' ใบไปยัง ' + result.printerName + ' แล้ว'
    }
  } catch (reason) {
    if (orderId.value !== printedOrderId) return
    if (reason instanceof ApiError && reason.status === 422) {
      tagPrintError.value = 'ข้อมูลแท็กไม่ถูกต้อง กรุณาโหลดออเดอร์ใหม่แล้วลองอีกครั้ง'
    } else if (reason instanceof ApiError && reason.status === 502) {
      tagPrintError.value = 'ไม่สามารถติดต่อเครื่องพิมพ์แท็กได้ กรุณาตรวจสอบเครื่องพิมพ์'
    } else {
      tagPrintError.value = 'ส่งคำขอพิมพ์แท็กไม่สำเร็จ กรุณาตรวจสอบเครื่องพิมพ์ก่อนลองอีกครั้ง'
    }
  } finally {
    tagPrinting.value = false
  }
}
function openItemGallery(orderItemId: string, itemId: string | null): void {
  if (!orderId.value || !orderItemId) return
  const normalizedItemId = itemId?.trim()
  const query = normalizedItemId && normalizedItemId !== 'null' ? { itemId: normalizedItemId } : undefined
  void router.push({ path: `/gallery/BEF-${orderId.value}-${orderItemId}`, query })
}

async function handleCapture(file: File): Promise<void> {
  const imageType = captureImageType.value
  const targetOrderId = orderId.value
  const quantity = captureWeight.value
  const itemCount = imageType === 'WEIGHT' ? readOrderImageItemCount(route.query) : null
  if (imageType === null || targetOrderId === '') return
  if (imageType === 'WEIGHT') {
    if (weightCaptureSubmitted) return
    weightCaptureSubmitted = true
  }
  const capture = orderImageStore.captureImage({ orderId: targetOrderId, imageType, file, quantity, itemCount })
  if (imageType === 'WEIGHT' || imageType === 'DOCUMENT') orderOverlay.close()
  await capture
}
async function addItem(payload: z.infer<typeof itemPayloadSchema>) {
  if (!selectedPriceListItem.value || itemSubmitting.value) return
  const targetOrderId = orderId.value
  const flowSequence = itemFlowSequence
  savingItemOrderId.value = targetOrderId
  try {
    await orderStore.addItem(orderItemCreateSchema.parse({ ...payload, orderId: targetOrderId, createdBy: currentActor() }))
    if (orderId.value !== targetOrderId) return
    await workOrderStore.loadDetail(targetOrderId)
    if (orderId.value === targetOrderId && flowSequence === itemFlowSequence) orderOverlay.close()
  } catch {
    return
  } finally {
    if (savingItemOrderId.value === targetOrderId) savingItemOrderId.value = null
  }
}

function selectPriceListItem(item: ItemDto): void {
  selectedPriceListItem.value = item
  clearItemError()
}

function openPriceListItemCreate(category: string | null, subcategory: string | null): void {
  if (!category || !subcategory) return
  void router.push(priceListItemCreateRoute({ orderId: orderId.value, category, subcategory }))
}

function changePriceListItem(): void {
  selectedPriceListItem.value = null
  clearItemError()
}

function closePriceListPicker(): void {
  if (isPriceListPickerOpen.value) orderOverlay.close()
}

function closeItemForm(): void {
  if (isItemFormOpen.value) orderOverlay.close()
}

function retryPriceList(): void {
  if (detailError.value) {
    void workOrderStore.loadDetail(orderId.value)
  } else {
    void itemsStore.load()
  }
}

function clearItemError() {
  orderStore.clearItemError(orderId.value)
}
</script>

<template>
  <AppLayout><ScrollRegion as="main" class="bg-surface pb-8"><div v-if="detailLoading && !currentOrder" class="space-y-4 p-4 animate-pulse"><div class="h-40 rounded-2xl bg-surface-container" /><div class="h-32 rounded-2xl bg-surface-container" /></div><p v-else-if="detailError" class="p-5 text-sm text-error">{{ detailError }}</p><template v-else-if="currentOrder"><div class="space-y-4 p-4"><div v-if="orderApprovalNotice" :role="orderApprovalNotice.success ? 'status' : 'alert'" class="flex items-start gap-2 rounded-xl px-3 py-2 text-sm" :class="orderApprovalNotice.success ? 'bg-success-container text-on-success-container' : 'bg-error-container text-on-error-container'"><span class="flex-1">{{ orderApprovalNotice.message }}</span><button type="button" class="shrink-0 rounded p-0.5" aria-label="Close ticket creation result" @click="orderApprovalNotice = null"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span></button></div><section class="relative overflow-hidden rounded-[20px] border border-lime/25 bg-primary px-5 pb-4 pt-3 text-on-primary shadow-lg"><div class="pointer-events-none absolute -right-[138px] -top-[112px] h-[270px] w-[270px] rounded-full border-[34px] border-lime/[0.17]" /><div class="pointer-events-none absolute -bottom-[21px] right-[38px] h-[42px] w-[42px] rounded-full bg-lime shadow-[-22px_-11px_0_color-mix(in_srgb,_var(--color-lime)_22%,_transparent)]" /><div class="relative flex items-start justify-between gap-3"><p class="font-label text-[9px] font-bold uppercase tracking-[0.18em] text-lime">Order detail</p><BaseBadge class="-mt-1 shrink-0" :label="presentationFor(currentOrder.status).label" size="lg" :uppercase="true" :tone="presentationFor(currentOrder.status).tone" /></div><h1 class="relative mt-1 truncate font-headline text-[26px] font-bold leading-tight tracking-tight">{{ currentCustomerName }}</h1><div class="relative mt-2 border-t border-white/15 pt-2"><template v-if="laundryWindow"><div class="flex items-baseline justify-between gap-3"><p class="font-label text-[9px] font-bold uppercase tracking-[0.14em] text-lime">Laundry window · {{ laundryWindow.span }} days</p><p v-if="laundryWindow.remaining > 0" class="shrink-0 font-headline text-xs font-bold text-lime">{{ laundryWindow.remaining }} days left</p><p v-else-if="laundryWindow.remaining === 0" class="shrink-0 font-headline text-xs font-bold text-lime">Due today</p><BaseBadge v-else class="shrink-0" :label="`${-laundryWindow.remaining} days overdue`" size="lg" tone="danger" variant="solid" /></div><div class="relative mt-1.5 h-1.5 rounded-full bg-white/20"><div class="h-full rounded-full bg-lime" :style="{ width: laundryWindow.percent + '%' }" /><span class="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-lime bg-primary" :style="{ left: laundryWindow.percent + '%' }" /></div></template><div class="mt-2 flex items-start justify-between gap-3"><div class="min-w-0"><p class="font-label text-[9px] font-bold uppercase tracking-wider text-lime">Pickup</p><p class="mt-0.5 font-headline text-[13px] font-bold">{{ currentOrder.receivedDate ? formatSheetDate(currentOrder.receivedDate) : 'Not set' }}</p></div><div class="min-w-0 text-right"><p class="font-label text-[9px] font-bold uppercase tracking-wider text-lime">Due</p><p class="mt-0.5 font-headline text-[13px] font-bold">{{ currentOrder.dueDate ? formatSheetDate(currentOrder.dueDate) : 'Not set' }}</p></div></div><div class="mt-2 flex items-start justify-between gap-3"><div class="min-w-0"><p class="font-label text-[9px] font-bold uppercase tracking-wider text-lime">Service</p><p class="mt-0.5 truncate font-headline text-[13px] font-bold">{{ serviceTypeLabel(currentOrder.serviceType) ?? '—' }}</p></div><div class="min-w-0 text-right"><p v-if="currentOrder.quantity !== null || totalWeightKg !== null" class="font-label text-[9px] font-bold uppercase tracking-wider text-lime">{{ currentOrder.quantity !== null ? (totalWeightKg !== null ? 'Quantity · Weight' : 'Quantity') : 'Weight' }}</p><p v-if="currentOrder.quantity !== null || totalWeightKg !== null" class="mt-0.5 font-headline text-[13px] font-bold"><span v-if="currentOrder.quantity !== null" :class="quantityMismatch ? 'text-error' : ''">{{ currentOrder.quantity }} pcs</span><span v-if="currentOrder.quantity !== null && totalWeightKg !== null"> · </span><span v-if="totalWeightKg !== null">{{ totalWeightKg }} kg</span></p></div></div><div v-if="currentOrder.invoiceNumber" class="mt-2 flex items-start justify-between gap-3"><p class="font-label text-[9px] font-bold uppercase tracking-wider text-lime">Invoice</p><p class="min-w-0 truncate font-headline text-[13px] font-bold">{{ currentOrder.invoiceNumber }}</p></div></div></section>
    <OrderFinishClosing
      v-if="currentOrder.status === 'COMPLETED' && currentOrder.orderId === orderId
        && can('PATCH', '/work-orders/' + encodeURIComponent(orderId)) && can('GET', '/job-tickets')"
      :key="orderId"
      :order-id="orderId"
    />
    <RouterLink v-if="continueIntake" :to="{ name: 'order-continue-intake', params: { orderId } }" class="inline-flex rounded-full bg-primary px-4 py-2 text-sm font-bold text-on-primary">Continue intake</RouterLink><section v-if="currentOrder.note" class="rounded-xl border border-outline-variant/20 bg-surface-container-low px-3 py-3 shadow-sm"><p class="font-label text-[9px] font-bold uppercase tracking-wider text-on-surface-variant">Note</p><p class="mt-1 whitespace-pre-wrap font-body text-sm leading-relaxed text-on-surface">{{ currentOrder.note }}</p></section><div><ListContainer class="overflow-hidden rounded-2xl shadow-sm" title="Items" icon="checkroom" count-label="" :loading="detailLoading" :error="detailError ?? undefined" :empty="currentOrder.items.length === 0" empty-text="No items yet" :skeleton-rows="3"><template #actions><OrderItemsMenu :reassigning="reassigning" :reassign-disabled="reassigning || detailLoading" @add-item="openItemOverlay" @open-album="openOrderGallery" @open-library="openPhotoLibrary" @register-garments="openUnassignedRegistration" :can-register="canRegisterPhotos" :analysing="photoAi.running.value" :analyse-disabled="photoAi.running.value || detailLoading || photoAi.pendingCount.value === 0" @analyse-photos="photoAi.run" @reassign-quantities="reassignQuantities" /></template><OrderItemRow v-for="(item, index) in currentOrder.items" :key="item.orderItemId ?? `${currentOrder.orderId}-${index}`" :item="item" :index="index" :photo-count="photoCounts.get(item.orderItemId) ?? 0" :can-register="canRegisterPhotos" @select="openItemGallery" @register="openRegistration" /></ListContainer><p v-if="reassignError" role="alert" class="mt-2 text-sm text-error">{{ reassignError }}</p><p v-if="photoAi.running.value" role="status" class="mt-2 text-sm text-on-surface-variant">AI is analysing {{ photoAi.photoCount.value }} {{ photoAi.photoCount.value === 1 ? 'photo' : 'photos' }} · {{ photoAi.elapsedLabel.value }}</p><div v-else-if="photoAi.notice.value" :role="photoAi.notice.value.success ? 'status' : 'alert'" class="mt-2 flex items-start gap-2 rounded-xl px-3 py-2 text-sm" :class="photoAi.notice.value.success ? 'bg-success-container text-on-success-container' : 'bg-error-container text-on-error-container'"><span class="flex-1">{{ photoAi.notice.value.message }}</span><button type="button" class="shrink-0 rounded p-0.5" aria-label="Close AI result" @click="photoAi.dismissNotice"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span></button></div><OrderTagPrintAction :total-count="tagCount" :can-print="canPrintTags" :printing="tagPrinting" :print-success="tagPrintSuccess" :print-error="tagPrintError" @print="openTagPrintConfirm" /></div><div class="-mx-4"><OrderImageSection :images="images" :loading="imagesLoading" :error="imagesError" :upload-error="uploadError" :uploading-count="uploadingCount" @capture="openCapture" @clear-upload-error="orderImageStore.clearUploadError" @preview="openImagePreview" /></div></div></template><p v-else class="p-5 text-sm text-on-surface-variant">Order not found</p></ScrollRegion><WeightPrompt :open="isWeightPromptOpen" input-id="order-image-weight" title="Enter weight" description="Enter the weight for this one photo. One bag per photo." with-count @submit="submitWeight" @close="orderOverlay.close" /><CameraOverlay :open="isSimpleCameraOpen" @close="orderOverlay.close" @capture="handleCapture" /><DocumentScannerOverlay :open="isDocumentScannerOpen" @close="orderOverlay.close" @capture="handleCapture" />
  <OrderApproveButton v-if="canApprove" class="absolute bottom-6 right-6 z-40" :saving="approving" :disabled="quantityMismatch || reassigning || detailLoading || itemSubmitting" :reason="quantityMismatch ? 'Quantity doesn’t match' : null" @approve="approveOrder" />
  <p v-if="approvalError" role="alert" class="absolute bottom-24 right-6 z-40 max-w-xs rounded-xl bg-error-container p-3 text-sm text-on-error-container">{{ approvalError }}</p>
  </AppLayout>
  <TagPrintConfirmDialog
    :open="tagPrintConfirmOpen"
    :total-count="tagCount ?? 1"
    :printing="tagPrinting"
    @close="closeTagPrintConfirm"
    @confirm="handlePrintTags"
  />
  <PhotoViewer :images="viewerImages" :active-id="activePhotoId" @change="changePhoto" @close="closePhotoViewer" />
  <PriceListItemPicker
    v-if="selectedPriceListItem === null"
    selection-mode="item"
    :open="isPriceListPickerOpen"
    :detail="orderId"
    :items="pickerItems"
    :loading="detailLoading || itemsStore.loading"
    :error="pickerError"
    :truncated="itemsStore.truncated"
    @close="closePriceListPicker"
    @retry="retryPriceList"
    @create="openPriceListItemCreate"
    @select="selectPriceListItem"
  />
  <OrderItemForm
    v-else
    :open="isItemFormOpen"
    :order-id="orderId"
    :selected-item="selectedPriceListItem"
    :is-submitting="itemSubmitting"
    :error="currentItemError"
    @close="closeItemForm"
    @change-item="changePriceListItem"
    @submit="addItem"
    @clear-error="clearItemError"
  />
  <GarmentRegistrationCamera
    v-if="registrationReady"
    :open="isRegistrationOpen"
    :tag="registrationTag"
    :has-photo="registrationPhoto !== null"
    :registered-count="registrationCount"
    :pending-count="pendingRegistrationTags.size"
    :tag-checking="registrationTag !== null && registrationLoading"
    :warning="registrationWarning"
    :errors="registrationErrors"
    :load-error="registrationLoadError"
    :item-label="registrationLabel"
    :reset-version="registrationResetVersion"
    @close="orderOverlay.close"
    @tag="acceptRegistrationTag"
    @photo="setRegistrationPhoto"
    @redo-tag="registrationTag = null"
    @retry="loadRegistrationTags(orderId)"
    @clear-error="index => registrationErrors.splice(index, 1)"
  />
  <div v-else-if="isRegistrationOpen" class="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-surface p-6 text-on-surface">
    <p role="alert">{{ detailLoading ? 'Loading garment…' : 'Garment not found' }}</p>
    <button type="button" class="rounded-full bg-primary px-5 py-2 text-on-primary" @click="orderOverlay.close">Close</button>
  </div>
</template>
