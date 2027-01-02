<script setup lang="ts">
import BaseBadge from '@/shared/components/BaseBadge.vue'
import InlineNotice from '@/shared/components/InlineNotice.vue'
import type { LinkMatchDto } from '@/data/customer-links/customer-links.service'
import { linkDate, linkedByLabel, platformLabel } from '../utils/customer-link'

withDefaults(defineProps<{
  match: LinkMatchDto
  nameOf: (staffId: string) => string
  selected?: boolean
}>(), { selected: false })
const emit = defineEmits<{ select: [] }>()
</script>

<template>
  <div
    class="overflow-hidden rounded-xl border bg-white"
    :class="selected ? 'border-primary ring-2 ring-primary' : 'border-outline-variant'"
    data-testid="link-match"
  >
    <label class="flex cursor-pointer items-start gap-3 p-3">
      <input
        type="radio"
        name="link-customer"
        class="mt-0.5 h-5 w-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
        :value="match.customerId"
        :checked="selected"
        @change="emit('select')"
      >
      <span class="flex min-w-0 flex-1 flex-col gap-1">
        <span class="break-words font-headline text-sm font-bold text-on-surface">{{ match.customerName || 'Unnamed customer' }}</span>
        <span class="flex flex-wrap items-center gap-x-2 gap-y-1 font-body text-xs text-on-surface-variant">
          <BaseBadge v-if="match.customerCode" :label="match.customerCode" />
          <span>{{ match.lastOrderDate ? `Last order ${linkDate(match.lastOrderDate)}` : 'No orders yet' }}</span>
        </span>
      </span>
    </label>

    <div v-if="match.accounts.length || match.profileConflict" class="flex flex-col gap-2 px-3 pb-3">
      <InlineNotice v-if="match.accounts.length" tone="warning" size="sm">
        Already has {{ match.accounts.length }} linked {{ match.accounts.length === 1 ? 'account' : 'accounts' }}
        <span v-for="account in match.accounts" :key="account.id" class="mt-1 block font-normal">
          {{ platformLabel(account.platform) }} · {{ linkDate(account.verifiedAt) }} · by {{ linkedByLabel(account.verifiedBy, nameOf) }}
        </span>
      </InlineNotice>
      <div v-if="match.profileConflict" class="rounded-xl bg-info-container px-3 py-2 text-sm text-on-info-container">
        <p class="font-semibold">Two different profiles. Neither is changed.</p>
        <p class="mt-2 text-xs font-bold uppercase">Customer record</p>
        <p class="whitespace-pre-wrap break-words">{{ match.profileConflict.customerProfile }}</p>
        <p class="mt-2 text-xs font-bold uppercase">New account</p>
        <p class="whitespace-pre-wrap break-words">{{ match.profileConflict.prospectProfile }}</p>
      </div>
    </div>
  </div>
</template>
