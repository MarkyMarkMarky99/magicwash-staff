<script setup lang="ts">
import { serviceTypeLabel } from '@/shared/utils/service-type-labels'
import { ref, toRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useCan } from '@/data/auth/use-can'
import { getWorkOrder, type WorkOrderDetailDto, type WorkOrderListDto } from '@/data/work-orders/work-order.service'
import { formatSheetDate } from '@/shared/utils/sheet-date'
import { useDuplicateInvoiceWarning } from '@/shared/composables/use-duplicate-invoice-warning'
import DetailOverlay from '@/shared/layouts/DetailOverlay.vue'
import ListContainer from '@/shared/components/ListContainer.vue'
import BaseDropdown from '@/shared/components/BaseDropdown.vue'

const props = defineProps<{
  open: boolean
  order: WorkOrderListDto | null
  canUsePackage: boolean
}>()

const emit = defineEmits<{
  close: []
  bookDelivery: []
  createInvoice: []
  usePackage: []
}>()

const router = useRouter()
const can = useCan()
const {
  warningInvoiceNumber,
  awaitingConfirmation,
  requestCreate,
  confirmCreate,
  cancelCreate,
  reset,
} = useDuplicateInvoiceWarning(toRef(props, 'order'))

const items = ref<WorkOrderDetailDto['items']>([])
const itemsError = ref(false)
let itemsSequence = 0
let requestedOrderId: string | null = null

async function loadItems(orderId: string) {
  const sequence = ++itemsSequence
  itemsError.value = false
  try {
    const detail = await getWorkOrder(orderId)
    if (sequence !== itemsSequence) return
    items.value = detail.items
  } catch {
    if (sequence !== itemsSequence) return
    items.value = []
    itemsError.value = true
  }
}

function clearItems() {
  itemsSequence += 1
  requestedOrderId = null
  items.value = []
  itemsError.value = false
}

watch(
  () => [props.open, props.order?.orderId] as const,
  ([open, orderId]) => {
    if (!open) {
      reset()
      clearItems()
      return
    }
    const id = orderId?.trim()
    if (!id) {
      clearItems()
      return
    }
    if (id === requestedOrderId) return
    clearItems()
    requestedOrderId = id
    void loadItems(id)
  },
  { immediate: true },
)

function handleClose() {
  reset()
  clearItems()
  emit('close')
}

function handleCreateInvoice() {
  if (requestCreate()) emit('createInvoice')
}

function confirmInvoiceCreation() {
  if (confirmCreate()) emit('createInvoice')
}

function viewPhotos() {
  if (!props.order) return
  router.replace(`/gallery/BEF-${props.order.orderId}`)
}
</script>

<template>
  <DetailOverlay :open="open" ariaLabel="Order details" @close="handleClose">
    <template #header>
      <div
        class="flex flex-none items-center justify-between gap-3 border-b border-outline-variant/20 px-4 pb-2 pr-14 pt-0.5"
      >
        <div class="min-w-0 flex-1">
          <p class="mb-0.5 font-label text-[9px] font-bold uppercase tracking-widest text-on-surface-variant">Order</p>
          <h2 class="truncate font-headline text-base font-bold text-primary">{{ order?.orderId || '-' }}</h2>
        </div>
      </div>

      <div v-if="order" class="flex-none space-y-3 px-4 pb-2 pt-3">
          <div class="flex items-stretch gap-2">
            <div class="flex-1 rounded-xl bg-surface-container-low px-3 py-2.5">
              <p class="mb-1 font-label text-[9px] uppercase tracking-wide text-on-surface-variant">Received</p>
              <p class="font-headline text-[13px] font-bold leading-tight text-on-surface">{{ formatSheetDate(order.receivedDate) }}</p>
            </div>
            <div class="flex items-center px-1">
              <span class="material-symbols-outlined text-[16px] leading-none text-outline" aria-hidden="true">arrow_forward</span>
            </div>
            <div class="flex-1 rounded-xl bg-surface-container-low px-3 py-2.5">
              <p class="mb-1 font-label text-[9px] uppercase tracking-wide text-on-surface-variant">Due</p>
              <p class="font-headline text-[13px] font-bold leading-tight text-on-surface">{{ formatSheetDate(order.dueDate) }}</p>
            </div>
          </div>

          <div v-if="warningInvoiceNumber" class="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-container/20 px-3 py-2.5 text-on-surface">
            <span class="material-symbols-outlined mt-0.5 shrink-0 text-[18px] leading-none text-warning" aria-hidden="true">warning</span>
            <p class="font-body text-xs leading-relaxed">
              This order already has invoice <span class="font-semibold">{{ warningInvoiceNumber }}</span>.
              You can still create another invoice.
            </p>
          </div>

          <div v-if="awaitingConfirmation" class="space-y-2 rounded-xl border border-warning/30 bg-warning-container/20 p-3">
            <p class="font-body text-xs leading-relaxed text-on-surface">
              Create another invoice for this order anyway?
            </p>
            <div class="flex gap-2">
              <button
                type="button"
                class="flex-1 rounded-xl bg-primary py-2.5 font-label text-[12px] font-semibold text-on-primary transition-all hover:bg-primary/90 active:scale-[0.98]"
                @click="confirmInvoiceCreation"
              >
                Go ahead
              </button>
              <button
                type="button"
                class="flex-1 rounded-xl bg-surface-container py-2.5 font-label text-[12px] font-semibold text-primary transition-all hover:bg-surface-container-high active:scale-[0.98]"
                @click="cancelCreate"
              >
                Cancel
              </button>
            </div>
          </div>
      </div>
    </template>

      <div class="px-4 py-4">
          <div v-if="order" class="space-y-4">
            <ListContainer
              :key="order.orderId"
              class="overflow-hidden rounded-2xl"
              title="Items"
              icon="checkroom"
              :count="order.quantity ?? items.length"
              count-label="pcs"
              :empty="items.length === 0"
              empty-text="No items yet"
            >
              <template #actions>
                <BaseDropdown panel-class="w-52 rounded-2xl border border-outline-variant/30 bg-surface-container-lowest py-1 shadow-2xl">
                  <template #trigger="{ open, setTrigger, toggle, triggerAttrs }">
                    <button
                      :ref="setTrigger"
                      v-bind="triggerAttrs"
                      type="button"
                      class="relative flex h-[22px] w-[22px] items-center justify-center rounded-full bg-surface-container text-on-surface-variant transition-all after:absolute after:-inset-2 after:content-[''] hover:bg-surface-container-high active:scale-95 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
                      aria-label="Order actions"
                      @click.stop="toggle"
                    >
                      <span class="material-symbols-outlined text-[14px] leading-none transition-transform" :class="open ? 'rotate-180' : ''" aria-hidden="true">expand_more</span>
                    </button>
                  </template>

                  <template #default="{ close }">
                    <div class="py-1">
                      <button
                        v-if="can('GET', '/laundry-photos')"
                        type="button"
                        class="flex w-full items-center gap-2 px-3 py-2 text-left font-body text-[12px] text-on-surface transition-colors hover:bg-surface-container-low focus:bg-surface-container-low focus:outline-none active:bg-surface-container"
                        @click="close(); viewPhotos()"
                      >
                        <span class="material-symbols-outlined text-[16px] leading-none text-primary" aria-hidden="true">photo_library</span>
                        View Photos
                      </button>
                      <button
                        v-if="can('POST', '/appointments')"
                        type="button"
                        class="flex w-full items-center gap-2 px-3 py-2 text-left font-body text-[12px] text-on-surface transition-colors hover:bg-surface-container-low focus:bg-surface-container-low focus:outline-none active:bg-surface-container"
                        @click="close(); emit('bookDelivery')"
                      >
                        <span class="material-symbols-outlined text-[16px] leading-none text-primary" aria-hidden="true">local_shipping</span>
                        Book Delivery
                      </button>
                      <button
                        v-if="can('POST', '/invoices') && !awaitingConfirmation"
                        type="button"
                        class="flex w-full items-center gap-2 px-3 py-2 text-left font-body text-[12px] text-on-surface transition-colors hover:bg-surface-container-low focus:bg-surface-container-low focus:outline-none active:bg-surface-container"
                        @click="close(); handleCreateInvoice()"
                      >
                        <span class="material-symbols-outlined text-[16px] leading-none text-primary" aria-hidden="true">receipt_long</span>
                        Create Invoice
                      </button>
                      <button
                        v-if="canUsePackage"
                        type="button"
                        class="flex w-full items-center gap-2 px-3 py-2 text-left font-body text-[12px] text-on-surface transition-colors hover:bg-surface-container-low focus:bg-surface-container-low focus:outline-none active:bg-surface-container"
                        @click="close(); emit('usePackage')"
                      >
                        <span class="material-symbols-outlined text-[16px] leading-none text-primary" aria-hidden="true">card_membership</span>
                        Use package credit
                      </button>
                    </div>
                  </template>
                </BaseDropdown>
              </template>
              <ul class="divide-y divide-outline-variant/10">
                <li
                  v-for="(item, index) in items"
                  :key="item.orderItemId || `${order.orderId}-${index}`"
                  class="flex items-center gap-3 px-4 py-3"
                >
                  <div class="min-w-0 flex-1">
                    <p class="truncate font-body text-sm font-medium leading-tight text-on-surface">
                      {{ item.description || '—' }}
                    </p>
                    <p v-if="item.serviceType" class="mt-0.5 font-body text-[11px] text-on-surface-variant">{{ serviceTypeLabel(item.serviceType) }}</p>
                  </div>
                  <span class="shrink-0 font-label text-[11px] font-semibold text-on-surface-variant">
                    {{ item.quantity ?? '-' }} pcs
                  </span>
                </li>
              </ul>
            </ListContainer>

            <p v-if="itemsError" class="font-body text-sm text-error">Unable to load items.</p>

            <div v-if="order.note" class="flex items-start gap-2 rounded-xl bg-surface-container-low px-3 py-2.5">
              <span class="material-symbols-outlined mt-0.5 shrink-0 text-[16px] leading-none text-on-surface-variant" aria-hidden="true">edit_note</span>
              <p class="font-body text-sm leading-relaxed text-on-surface-variant">{{ order.note }}</p>
            </div>
          </div>
      </div>
  </DetailOverlay>
</template>
