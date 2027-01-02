<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import { appendPackageTransactionRequestSchema } from '@contracts/customer-packages/customer-package-api.schema'
import AppLayout from '@/shared/layouts/AppLayout.vue'
import ScrollRegion from '@/shared/components/ScrollRegion.vue'
import BottomNavBar from '@/shared/components/BottomNavBar.vue'
import {
  appointmentCreateRoute,
  invoiceCreateRoute,
} from '@/shared/navigation/form-routes'
import { useCustomerOrderHistoryStore } from '../stores/customer-order-history.store'
import { useOrderSheetRoute } from '@/features/customers/composables/useOrderSheetRoute'
import OrderDetailSheet from '../components/OrderDetailSheet.vue'
import OrderHistoryCustomerCard from '../components/OrderHistoryCustomerCard.vue'
import OrderList from '../components/OrderList.vue'
import CustomerPackagesSection from '../components/CustomerPackagesSection.vue'
import CustomerInvoicesSection from '../components/CustomerInvoicesSection.vue'
import CustomerAppointmentsSection from '../components/CustomerAppointmentsSection.vue'
import CustomerLinkedAccountsSection from '../components/CustomerLinkedAccountsSection.vue'
import CustomerSectionIcon from '../components/CustomerSectionIcon.vue'
import OrderPackageUsageOverlay from '../components/OrderPackageUsageOverlay.vue'
import { useCustomerPackagesStore } from '../stores/customer-packages.store'
import { useCustomerInvoicesStore } from '@/data/invoices/customer-invoices.store'
import { useOrderPackageUsageRoute } from '../composables/useOrderPackageUsageRoute'
import { resolveCustomerTab } from '../utils/customer-tab'
import { currentActor } from '@/shared/config/actor'
import { useCan } from '@/data/auth/use-can'

const props = defineProps<{
  customerId: string
  tab?: string
}>()

const can = useCan()
const router = useRouter()
const route = useRoute()
const activeTab = computed(() => resolveCustomerTab(props.tab))
// A section shows only when the role can read what it lists.
const items = computed(() => [
  { key: 'orders', icon: 'local_laundry_service', label: 'Orders', read: '/work-orders' },
  { key: 'packages', icon: 'confirmation_number', label: 'Packages', read: '/customer-packages' },
  { key: 'invoices', icon: 'description', label: 'Invoices', read: '/invoices' },
  { key: 'appointments', icon: 'event', label: 'Appointments', read: '/appointments' },
].filter((item) => can('GET', item.read)))
const packagesStore = useCustomerPackagesStore()
const invoicesStore = useCustomerInvoicesStore()
const { isOpen: usageOpen, open: openUsage, close: closeUsage } = useOrderPackageUsageRoute()
const usageErrors = ref<Record<string, string>>({})
const blockedUsageOrders = ref(new Set<string>())
const activePackages = computed(() => packagesStore.items.filter(
  (item) => item.status === 'ACTIVE' && item.customerId === props.customerId,
))
const actor = computed(() => {
  const raw = route.query.by
  return currentActor(Array.isArray(raw) ? raw[0] : raw)
})
const store = useCustomerOrderHistoryStore()
const { customer, orders, customerLoading, customerError } = storeToRefs(store)
const { openOrderId, open: openSheet, close: closeSheet } = useOrderSheetRoute()

const selectedOrder = computed(
  () => orders.value.find((order) => order.customerId === props.customerId
    && order.orderId?.trim() === openOrderId.value) ?? null,
)
const sheetOpen = computed(() => selectedOrder.value !== null)
const usageOrderKey = computed(() => JSON.stringify([props.customerId, openOrderId.value]))
const usageRetryBlocked = computed(() => blockedUsageOrders.value.has(usageOrderKey.value))
const usageError = computed(() => usageErrors.value[usageOrderKey.value] ?? packagesStore.error)

function selectTab(tab: string) {
  router.replace({ name: 'customer-detail', params: { customerId: props.customerId, tab: resolveCustomerTab(tab) } })
}

function usePackage() {
  if (!selectedOrder.value || packagesStore.loading || !activePackages.value.length) return
  if (!usageRetryBlocked.value) delete usageErrors.value[usageOrderKey.value]
  openUsage()
}

async function submitUsage(value: { customerPackageId: string; creditsUsed: number; notes: string }) {
  const order = selectedOrder.value
  if (!order || usageRetryBlocked.value || packagesStore.submittingUsage || packagesStore.loading) return
  const key = usageOrderKey.value
  if (!activePackages.value.some((item) => item.customerPackageId === value.customerPackageId)
    || !Number.isFinite(value.creditsUsed) || value.creditsUsed <= 0) {
    usageErrors.value[key] = 'Select an active package and enter a positive credit amount.'
    return
  }
  const parsed = appendPackageTransactionRequestSchema.safeParse({
    customerPackageId: value.customerPackageId, type: 'USAGE', creditChange: -value.creditsUsed,
    referenceSource: 'ORDER', referenceId: order.orderId.trim(),
    notes: value.notes.trim() || null, createdBy: actor.value,
  })
  if (!parsed.success) {
    usageErrors.value[key] = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join(', ')
    return
  }
  delete usageErrors.value[key]
  const result = await packagesStore.recordUsage(parsed.data)
  if (!result) return
  if (result.kind === 'created') {
    blockedUsageOrders.value.add(key)
    await packagesStore.load(props.customerId, true)
    if (usageOrderKey.value === key && activeTab.value === 'orders' && usageOpen.value) closeUsage()
    blockedUsageOrders.value.delete(key)
  } else if (result.kind === 'validation_error') {
    usageErrors.value[key] = result.issues.map((issue) => `${issue.path}: ${issue.message}`).join(', ')
  } else if (result.kind === 'transaction_write_failed' && result.certainty === 'unknown') {
    blockedUsageOrders.value.add(key)
    usageErrors.value[key] = 'This write may already have gone through. Retry is blocked. Verify package activity and reconcile the outcome before recording more usage for this order.'
  } else {
    usageErrors.value[key] = result.kind === 'package_not_found' ? 'Package was not found.' : result.message
  }
}

function loadCustomer() {
  store.load(props.customerId)
}

function openOrder(orderId: string) {
  openSheet(orderId)
}

function bookDelivery() {
  const order = selectedOrder.value
  if (!customer.value || !order) return
  const orderId = order.orderId?.trim()
  if (!orderId || order.customerId !== customer.value.customerId) return
  router.push(appointmentCreateRoute({ customerId: customer.value.customerId, orderId }))
}

function createInvoice() {
  const order = selectedOrder.value
  if (!customer.value || !order) return
  const orderId = order.orderId?.trim()
  const customerId = customer.value.customerId.trim()
  if (!orderId || !customerId || order.customerId.trim() !== customerId) return
  router.push(invoiceCreateRoute({ customerId, orderId }))
}

onMounted(loadCustomer)
watch(() => props.customerId, loadCustomer)
watch([activeTab, () => props.customerId, openOrderId], ([tab, id, orderId]) => {
  if (tab === 'packages' || (tab === 'orders' && orderId)) void packagesStore.load(id)
  if (tab === 'invoices') void invoicesStore.load(id)
}, { immediate: true })
</script>

<template>
  <AppLayout>
    <ScrollRegion as="main" class="bg-surface pb-14">
      <p v-if="customerLoading" class="px-4 py-6 text-sm text-on-surface-variant">
        Loading customer...
      </p>
      <p v-else-if="customerError" class="px-4 py-4 text-sm text-error">
        Unable to load customer details.
      </p>

      <OrderHistoryCustomerCard v-if="customer" :customer="customer">
        <template #actions>
          <button
            v-if="can('PATCH', `/customers/${customerId}`)"
            type="button"
            class="-m-1 flex shrink-0 p-1 text-primary transition hover:opacity-70 active:scale-95"
            @click="router.push({ name: 'customer-edit', params: { customerId } })"
          >
            <span class="material-symbols-outlined text-[16px]" aria-hidden="true">edit</span>
            Edit
          </button>
        </template>
      </OrderHistoryCustomerCard>
      <CustomerLinkedAccountsSection
        v-if="customer && customer.customerId === customerId && can('GET', `/customers/${customerId}/linked-accounts`)"
        :customer-id="customerId"
        :customer-name="customer.customerName ?? ''"
      />
      <OrderList v-if="activeTab === 'orders'" :customer-id="customerId" :price-group="customer?.priceGroup ?? null" @select-order="openOrder" />
      <CustomerPackagesSection v-else-if="activeTab === 'packages'" :customer-id="customerId" />
      <CustomerInvoicesSection v-else-if="activeTab === 'invoices'" :customer-id="customerId" />
      <CustomerAppointmentsSection v-else :customer-id="customerId" />
    </ScrollRegion>

    <OrderDetailSheet
      v-if="activeTab === 'orders'"
      :open="sheetOpen && !usageOpen"
      :order="selectedOrder"
      :can-use-package="!packagesStore.loading && activePackages.length > 0 && can('POST', '/package-transactions')"
      @close="closeSheet"
      @book-delivery="bookDelivery"
      @create-invoice="createInvoice"
      @use-package="usePackage"
    />
    <OrderPackageUsageOverlay
      v-if="activeTab === 'orders' && selectedOrder"
      :key="usageOrderKey"
      :open="usageOpen"
      :order-id="selectedOrder.orderId"
      :packages="activePackages"
      :loading="packagesStore.loading"
      :error="usageError"
      :submitting="packagesStore.submittingUsage"
      :retry-blocked="usageRetryBlocked"
      @close="closeUsage"
      @submit="submitUsage"
    />
    <BottomNavBar :items="items" :active-key="activeTab" ariaLabel="Customer sections" @select="selectTab">
      <template #icon="{ item }"><CustomerSectionIcon :name="item.key" /></template>
    </BottomNavBar>
  </AppLayout>
</template>
