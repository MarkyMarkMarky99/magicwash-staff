<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import { useCan } from '@/data/auth/use-can'
import { customerTypeSchema } from '@contracts/customers/customer-api.schema'
import { matchesCustomerKeyword } from '@shared/utils/customer-search'
import ListPageLayout from '@/shared/layouts/ListPageLayout.vue'
import { invalidate } from '@/shared/api/response-cache'
import ListContainer from '@/shared/components/ListContainer.vue'
import CustomerTypeTabs from '../components/CustomerTypeTabs.vue'
import CustomerCard from '../components/CustomerCard.vue'
import { useCustomerStore } from '@/data/customers/customer.store'
import { useCustomerFilterRoute } from '../composables/useCustomerFilterRoute'

const customerStore = useCustomerStore()
const router = useRouter()
const can = useCan()
const { customers, loading, error, truncated } = storeToRefs(customerStore)

const { filter, updateFilter } = useCustomerFilterRoute()

const typeCounts = computed<Record<string, number>>(() => {
  const counts: Record<string, number> = { all: customers.value.length }
  for (const type of customerTypeSchema.options) {
    counts[type] = customers.value.filter((c) => c.customerType === type).length
  }
  return counts
})

const filteredCustomers = computed(() => {
  let list = customers.value

  const type = filter.value.customerType
  if (type) list = list.filter((c) => c.customerType === type)

  const keyword = filter.value.keyword
  if (keyword.trim()) list = list.filter((c) => matchesCustomerKeyword(c, keyword))

  return list
})

const activeType = computed(() => filter.value.customerType ?? 'all')

function selectType(key: string) {
  updateFilter({ customerType: key === 'all' ? null : (key as typeof filter.value.customerType) })
}

onMounted(() => {
  customerStore.loadCustomers()
})

async function refreshList(): Promise<void> {
  invalidate('/api/customers')
  await customerStore.loadCustomers(true)
}
</script>

<template>
  <ListPageLayout>
    <template #filters>
      <div class="flex-none bg-primary text-on-primary w-full min-w-0">
      <CustomerTypeTabs :active-type="activeType" :counts="typeCounts" @select="selectType" />
      </div>
    </template>

    <ListContainer :refresh="refreshList"
      title="Customers"
      icon="group"
      :count="filteredCustomers.length"
      count-label="Customers"
      searchable
      :search-value="filter.keyword"
      search-placeholder="Search customers"
      @update:search-value="updateFilter({ keyword: $event })"
      :loading="loading"
      :error="error ?? undefined"
      :empty="filteredCustomers.length === 0"
      empty-text="No customers"
      :skeleton-rows="4"
    >
      <template #actions>
        <button
          v-if="can('GET', '/customer-link-requests')"
          type="button"
          class="-my-0.5 inline-flex h-8 w-8 items-center justify-center rounded-full text-primary transition-colors hover:bg-primary/10 active:bg-primary/20 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
          aria-label="Account link requests"
          title="Account link requests"
          @click="router.push({ name: 'customer-link-requests' })"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">how_to_reg</span>
        </button>
        <button
          v-if="can('POST', '/customers')"
          type="button"
          class="-my-0.5 inline-flex h-8 w-8 items-center justify-center rounded-full text-primary transition-colors hover:bg-primary/10 active:bg-primary/20 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
          aria-label="Add customer"
          @click="router.push({ name: 'customer-create' })"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">person_add</span>
        </button>
      </template>
      <p v-if="truncated" role="status" class="bg-warning-container/50 px-4 py-2 font-body text-xs text-on-warning-container">
        รายชื่อลูกค้าอาจไม่ครบ เนื่องจากมีมากกว่า 2,000 รายการ
      </p>
      <CustomerCard
        v-for="c in filteredCustomers"
        :key="c.customerId"
        :customer="c"
      />
    </ListContainer>
  </ListPageLayout>
</template>
