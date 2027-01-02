<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import InlineNotice from '@/shared/components/InlineNotice.vue'
import ListContainer from '@/shared/components/ListContainer.vue'
import ConfirmOverlay from '@/shared/layouts/ConfirmOverlay.vue'
import { useCan } from '@/data/auth/use-can'
import { useStaffStore } from '@/data/staff/staff.store'
import type { LinkedAccountDto } from '@/data/customer-links/customer-links.service'
import { useLinkedAccounts } from '../composables/useLinkedAccounts'
import { useQueryValueRoute } from '../composables/useQueryValueRoute'
import { linkDate, linkedByLabel, platformBrand, platformLabel } from '../utils/customer-link'
import SocialLogo from './SocialLogo.vue'

const props = withDefaults(defineProps<{
  customerId: string
  customerName?: string
}>(), { customerName: '' })

const can = useCan()
const staffStore = useStaffStore()
const { accounts, loading, loaded, error, unlinking, unlinkError, load, unlink } = useLinkedAccounts(() => props.customerId)
const { value: unlinkId, open, close } = useQueryValueRoute('unlink')

if (!staffStore.directoryLoaded && !staffStore.directoryLoading) void staffStore.loadDirectory()

const canUnlink = computed(() => can('DELETE', `/customers/${props.customerId}/linked-accounts/identity`))
const target = computed(() => canUnlink.value ? accounts.value.find((account) => account.id === unlinkId.value) ?? null : null)
const shown = ref<LinkedAccountDto | null>(null)

watch(target, (account) => {
  if (account) shown.value = account
}, { immediate: true })

watch([unlinkId, loaded], ([id, ready]) => {
  if (id && ready && !target.value && !loading.value) close()
})

async function confirmUnlink() {
  const account = target.value
  if (!account) return
  if (await unlink(account.id) && unlinkId.value === account.id) close()
}
</script>

<template>
  <ListContainer
    title="Linked accounts"
    icon="link"
    count-label="linked"
    :count="loaded && !error ? accounts.length : undefined"
    :loading="loading && !loaded"
    :error="error"
    :empty="accounts.length === 0"
    empty-text="No linked accounts"
    :skeleton-rows="1"
  >
    <template #error>
      <div class="flex items-center justify-between gap-3 px-4 py-3">
        <p role="alert" class="font-body text-sm text-error">{{ error }}</p>
        <button type="button" class="shrink-0 rounded-full border border-outline-variant px-4 py-2 font-body text-xs font-bold text-primary" @click="load">Retry</button>
      </div>
    </template>
    <div v-for="account in accounts" :key="account.id" class="flex items-center gap-3 px-4 py-3">
      <SocialLogo :brand="platformBrand(account.platform)" />
      <div class="min-w-0 flex-1">
        <p class="font-headline text-sm font-bold text-on-surface">{{ platformLabel(account.platform) }}</p>
        <p class="break-words font-body text-xs text-on-surface-variant">Linked {{ linkDate(account.verifiedAt) }} · by {{ linkedByLabel(account.verifiedBy, staffStore.nameOf) }}</p>
      </div>
      <button
        v-if="canUnlink"
        type="button"
        class="min-h-10 shrink-0 rounded-full border border-error/40 px-4 font-body text-xs font-bold text-error focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
        @click="open(account.id)"
      >Unlink</button>
    </div>
  </ListContainer>

  <ConfirmOverlay
    :open="target !== null"
    title="Unlink this account?"
    :description="shown ? `The person using this ${platformLabel(shown.platform)} account loses access to ${customerName || 'this customer'} at once.` : ''"
    cancel-label="Cancel"
    :confirm-label="unlinking ? 'Unlinking…' : 'Unlink'"
    :confirm-disabled="unlinking"
    @close="close"
    @confirm="confirmUnlink"
  >
    <InlineNotice v-if="unlinkError" tone="error" size="sm">{{ unlinkError }}</InlineNotice>
  </ConfirmOverlay>
</template>
