<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import ListPageLayout from '@/shared/layouts/ListPageLayout.vue'
import ListContainer from '@/shared/components/ListContainer.vue'
import InlineNotice from '@/shared/components/InlineNotice.vue'
import { useCan } from '@/data/auth/use-can'
import { useStaffStore } from '@/data/staff/staff.store'
import {
  registerTelegramApprover,
  type ApproveLinkInput,
  type LinkRequestDto,
  type RegisterTelegramStaffInput,
} from '@/data/customer-links/customer-links.service'
import { ApiError } from '@/shared/api/api-client'
import LinkRequestRow from '../components/LinkRequestRow.vue'
import LinkRequestSheet from '../components/LinkRequestSheet.vue'
import TelegramApproversForm from '../components/TelegramApproversForm.vue'
import { useLinkRequests, type DecisionOutcome } from '../composables/useLinkRequests'
import { useQueryValueRoute } from '../composables/useQueryValueRoute'
import { approverOptions, customerTitle } from '../utils/customer-link'

const can = useCan()
const staffStore = useStaffStore()
const { requests, initialLoading, loaded, error, submitting, decisionError, load, approve, reject } = useLinkRequests()
const { value: requestId, open, close } = useQueryValueRoute('request')

const notice = ref<{ tone: 'success' | 'warning'; text: string } | null>(null)
const selected = computed(() => requests.value.find((request) => request.id === requestId.value) ?? null)
const shown = ref<LinkRequestDto | null>(null)
const decided = new Set<string>()

watch(selected, (request) => {
  if (request) shown.value = request
})

const isAdmin = computed(() => can('POST', '/customer-link-requests/telegram-staff'))
const staffOptions = computed(() => approverOptions(staffStore.items))
const registering = ref(false)
const registerError = ref('')
const registerSuccess = ref('')
const registeredCount = ref(0)

async function showRequested(): Promise<void> {
  const id = requestId.value
  if (!id || !loaded.value || decided.has(id)) return
  if (!selected.value) {
    notice.value = { tone: 'warning', text: 'That request is no longer open.' }
    close()
    return
  }
  await nextTick()
  document.querySelector(`[data-request-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' })
}

function openRequest(id: string) {
  notice.value = null
  open(id)
}

watch(requestId, async (id) => {
  decisionError.value = ''
  if (!id || !loaded.value) return
  if (!selected.value && !decided.has(id)) await load()
  if (requestId.value === id && !error.value) await showRequested()
})

async function finish(id: string, outcome: DecisionOutcome, success: string): Promise<void> {
  if (outcome !== 'done' && outcome !== 'conflict') return
  decided.add(id)
  notice.value = outcome === 'done'
    ? { tone: 'success', text: success }
    : { tone: 'warning', text: 'Someone already decided this request, or the data changed. The list has been reloaded.' }
  if (requestId.value === id) close()
  await load()
  if (requests.value.some((request) => request.id === id)) decided.delete(id)
}

async function approveRequest(input: ApproveLinkInput): Promise<void> {
  const request = selected.value
  const match = request?.matches.find((item) => item.customerId === input.customerId)
  if (!request || !match) return
  await finish(request.id, await approve(request.id, input), `Linked to ${customerTitle(match)}.`)
}

async function rejectRequest(): Promise<void> {
  const request = selected.value
  if (!request) return
  await finish(request.id, await reject(request.id), 'Request rejected.')
}

async function register(input: RegisterTelegramStaffInput): Promise<void> {
  registering.value = true
  registerError.value = ''
  registerSuccess.value = ''
  try {
    await registerTelegramApprover(input)
    registerSuccess.value = `${staffStore.nameOf(input.staffId)} can now decide requests from Telegram.`
    registeredCount.value += 1
  } catch (reason) {
    registerError.value = reason instanceof ApiError ? reason.message : 'Could not register. Please try again.'
  } finally {
    registering.value = false
  }
}

onMounted(async () => {
  if (!staffStore.directoryLoaded && !staffStore.directoryLoading) void staffStore.loadDirectory()
  if (isAdmin.value) void staffStore.loadRoster()
  await load()
  await showRequested()
})
</script>

<template>
  <ListPageLayout>
    <ListContainer
      title="Link requests"
      icon="how_to_reg"
      count-label="open"
      :count="loaded ? requests.length : undefined"
      :refresh="load"
      :loading="initialLoading"
      :error="loaded ? null : error"
      :empty="requests.length === 0 && !notice && !error"
      :skeleton-rows="3"
    >
      <template #error>
        <div class="flex flex-col items-start gap-3 px-4 py-5">
          <p role="alert" class="font-body text-sm text-error">{{ error }}</p>
          <button type="button" class="rounded-full border border-outline-variant px-5 py-2 font-body text-sm font-bold text-primary" @click="load">Retry</button>
        </div>
      </template>
      <template #empty>
        <div class="flex flex-col items-center gap-2 px-6 py-12 text-center">
          <span class="material-symbols-outlined text-[40px] text-outline" aria-hidden="true">how_to_reg</span>
          <p class="font-headline text-sm font-bold text-on-surface">No open requests</p>
          <p class="font-body text-xs text-on-surface-variant">New account link requests appear here.</p>
        </div>
      </template>
      <div v-if="notice" class="px-4 py-3">
        <InlineNotice :tone="notice.tone" size="sm" dismissible @dismiss="notice = null">{{ notice.text }}</InlineNotice>
      </div>
      <div v-if="error" class="px-4 py-3">
        <InlineNotice tone="error" size="sm">{{ error }}</InlineNotice>
      </div>
      <p v-if="!requests.length && !error" class="px-4 py-5 font-body text-sm text-on-surface-variant">No open requests</p>
      <LinkRequestRow
        v-for="request in requests"
        :key="request.id"
        :request="request"
        @select="openRequest(request.id)"
      />
    </ListContainer>

    <TelegramApproversForm
      v-if="isAdmin"
      class="mt-3"
      :staff-options="staffOptions"
      :staff-loading="staffStore.loading && !staffStore.loaded"
      :staff-error="staffStore.error ? 'Unable to load staff.' : ''"
      :submitting="registering"
      :error="registerError"
      :success="registerSuccess"
      :saved-count="registeredCount"
      @submit="register"
    />

    <LinkRequestSheet
      :open="selected !== null"
      :request="shown"
      :name-of="staffStore.nameOf"
      :submitting="submitting"
      :error="decisionError"
      @close="close"
      @approve="approveRequest"
      @reject="rejectRequest"
    />
  </ListPageLayout>
</template>
