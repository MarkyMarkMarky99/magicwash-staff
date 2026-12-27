<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import GenericTabs from '@/shared/components/GenericTabs.vue'
import InlineNotice from '@/shared/components/InlineNotice.vue'
import ListContainer from '@/shared/components/ListContainer.vue'
import ListPageLayout from '@/shared/layouts/ListPageLayout.vue'
import { formatCustomerLabel } from '@/shared/utils/customer-label'
import { todaySheetDate } from '@/shared/utils/sheet-date'
import { useActiveOrderStore } from '@/data/active-orders/active-order.store'
import { useCustomerStore } from '@/data/customers/customer.store'
import ActiveOrderCard from '../components/ActiveOrderCard.vue'
import { ACTIVE_ORDER_TABS, countByTab, emptyListText, filterByKeyword, filterByTab, parseActiveOrderTab } from '../active-order-view'

const REFRESH_MS = 120_000

const route = useRoute()
const router = useRouter()
const store = useActiveOrderStore()
const customerStore = useCustomerStore()
const { orders, loading, error } = storeToRefs(store)
const { customers } = storeToRefs(customerStore)

const listQuery = ref(route.query)
watch(() => route.query, (query) => {
  if (route.name === 'active-orders') listQuery.value = query
})
const activeTab = computed(() => parseActiveOrderTab(listQuery.value.tab))
const keyword = computed(() => {
  const raw = listQuery.value.keyword
  return String((Array.isArray(raw) ? raw[0] : raw) ?? '')
})

const customersById = computed(() => new Map(
  customers.value.map((customer) => [customer.customerId, customer]),
))
const matches = computed(() => filterByKeyword(orders.value ?? [], keyword.value, customersById.value))
const rows = computed(() => filterByTab(matches.value, activeTab.value))
const tabs = computed(() => {
  const counts = countByTab(matches.value)
  return ACTIVE_ORDER_TABS.map(({ key, label }) => ({ key, label, count: orders.value === null ? undefined : counts[key] }))
})
const title = computed(() => ACTIVE_ORDER_TABS.find((tab) => tab.key === activeTab.value)?.label ?? 'All')
const listLoading = computed(() => orders.value === null && (loading.value || !error.value))
const listError = computed(() => orders.value === null && !loading.value ? error.value : null)
const today = ref(todaySheetDate())

function customerLabel(customerId: string): string {
  const customer = customersById.value.get(customerId)
  return formatCustomerLabel(customer?.customerName, customer?.customerIndex) || customerId
}
function replaceQuery(key: 'tab' | 'keyword', value: string | undefined): void {
  if (route.name !== 'active-orders') return
  const query = { ...route.query, [key]: value }
  if (!value) delete query[key]
  void router.replace({ name: 'active-orders', query })
}
function changeTab(key: string): void {
  const tab = parseActiveOrderTab(key)
  replaceQuery('tab', tab === 'all' ? undefined : tab)
}

async function refresh(): Promise<void> {
  today.value = todaySheetDate()
  await store.load()
}

let timer: ReturnType<typeof setInterval> | undefined
function tick(): void {
  if (document.visibilityState === 'visible' && !loading.value) void refresh()
}
function refreshVisible(): void {
  if (document.visibilityState === 'visible') void refresh()
}
function stopRefreshing(): void {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', refreshVisible)
}
onActivated(() => {
  stopRefreshing()
  void customerStore.loadCustomers()
  void refresh()
  timer = setInterval(tick, REFRESH_MS)
  document.addEventListener('visibilitychange', refreshVisible)
})
onDeactivated(stopRefreshing)
onBeforeUnmount(stopRefreshing)
</script>

<template>
  <ListPageLayout>
    <template #filters>
      <GenericTabs :tabs="tabs" :active-key="activeTab" @select="changeTab" />
    </template>

    <div v-if="orders !== null && error" class="px-4 pt-3">
      <InlineNotice tone="error">Could not refresh. Showing the last loaded list.</InlineNotice>
    </div>

    <ListContainer
      class="!bg-surface" :refresh="refresh" :title="title" icon="pending_actions" :count="orders === null ? undefined : rows.length" count-label="orders"
      searchable :search-value="keyword" search-placeholder="Search customer, phone or order no." @update:search-value="replaceQuery('keyword', $event)"
      :loading="listLoading" :error="listError" :empty="orders !== null && rows.length === 0" :empty-text="emptyListText(activeTab, keyword)" :skeleton-rows="5"
    >
      <template #error>
        <div class="px-4 py-6 text-center">
          <p role="alert" class="text-sm text-error">{{ error }}</p>
          <button type="button" class="mt-3 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime" @click="refresh">Try again</button>
        </div>
      </template>
      <ul class="grid gap-2.5 px-3 py-2.5">
        <ActiveOrderCard v-for="order in rows" :key="order.orderId" :order="order" :customer-label="customerLabel(order.customerId)" :today="today" />
      </ul>
    </ListContainer>
  </ListPageLayout>
</template>
