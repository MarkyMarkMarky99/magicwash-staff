<script setup lang="ts">
import { computed, ref } from 'vue'
import FormOptionGrid from '@/shared/components/FormOptionGrid.vue'
import InlineNotice from '@/shared/components/InlineNotice.vue'
import type { ApproveLinkInput, LinkRequestDto } from '@/data/customer-links/customer-links.service'
import {
  customerTitle,
  platformLabel,
  VERIFICATION_OPTIONS,
  verificationLabel,
  type VerificationMethod,
} from '../utils/customer-link'
import LinkMatchOption from './LinkMatchOption.vue'

const props = withDefaults(defineProps<{
  request: LinkRequestDto
  nameOf: (staffId: string) => string
  submitting?: boolean
  error?: string
}>(), { submitting: false, error: '' })

const emit = defineEmits<{
  approve: [input: ApproveLinkInput]
  reject: []
}>()

const step = ref<'choose' | 'approve' | 'reject'>('choose')
const customerId = ref('')
const method = ref<VerificationMethod | ''>('')

const chosen = computed(() => props.request.matches.find((match) => match.customerId === customerId.value) ?? null)
const ready = computed(() => chosen.value !== null && method.value !== '')
const shownStep = computed(() => step.value === 'approve' && !ready.value ? 'choose' : step.value)
const channel = computed(() => platformLabel(props.request.platform))
const chatName = computed(() => props.request.name || 'No chat name')

function approve() {
  if (!chosen.value || !method.value || props.submitting) return
  emit('approve', { customerId: chosen.value.customerId, verificationMethod: method.value })
}

const primaryButton = 'min-h-11 flex-1 rounded-full px-4 py-2 font-body text-sm font-bold disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime'
const secondaryButton = 'min-h-11 rounded-full border border-outline-variant px-5 py-2 font-body text-sm font-semibold text-on-surface disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime'
</script>

<template>
  <div class="flex flex-col gap-4 px-4 pt-4">
    <template v-if="shownStep === 'choose'">
      <template v-if="request.matches.length">
        <fieldset class="flex flex-col gap-3">
          <legend class="mb-2 font-headline text-sm font-bold text-primary">Which customer is this?</legend>
          <LinkMatchOption
            v-for="match in request.matches"
            :key="match.customerId"
            :match="match"
            :name-of="nameOf"
            :selected="match.customerId === customerId"
            @select="customerId = match.customerId"
          />
        </fieldset>
        <FormOptionGrid
          label="How did you check?"
          :model-value="method"
          :options="[...VERIFICATION_OPTIONS]"
          @update:model-value="method = $event"
        />
      </template>
      <InlineNotice v-else tone="warning" icon="person_off">
        <span>No customer has this phone number. Correct the phone number on the customer's record first, then open this request again. Until then you can only reject it.</span>
      </InlineNotice>
    </template>

    <template v-else-if="shownStep === 'approve' && chosen">
      <h3 class="break-words font-headline text-lg font-bold text-primary">Link this {{ channel }} account to {{ customerTitle(chosen) }}?</h3>
      <dl class="flex flex-col gap-3 rounded-xl border border-outline-variant bg-white p-3 font-body text-sm">
        <div><dt class="text-xs text-on-surface-variant">Chat name</dt><dd class="break-words font-semibold">{{ chatName }}</dd></div>
        <div><dt class="text-xs text-on-surface-variant">Phone</dt><dd class="font-semibold">{{ request.phone }}</dd></div>
        <div><dt class="text-xs text-on-surface-variant">Checked by</dt><dd class="font-semibold">{{ verificationLabel(method) }}</dd></div>
      </dl>
      <InlineNotice tone="warning" icon="visibility">
        <span>This account will be able to see the orders of {{ customerTitle(chosen) }}.<template v-if="chosen.accounts.length"> Accounts already linked keep their access.</template></span>
      </InlineNotice>
    </template>

    <template v-else>
      <h3 class="break-words font-headline text-lg font-bold text-primary">Reject the request from {{ chatName }}?</h3>
      <p class="font-body text-sm text-on-surface-variant">This {{ channel }} account is not linked to any customer.</p>
    </template>

    <InlineNotice v-if="error" tone="error">{{ error }}</InlineNotice>

    <footer class="sticky bottom-0 -mx-4 flex gap-2 border-t border-outline-variant/30 bg-surface px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      <template v-if="shownStep === 'choose'">
        <button type="button" :class="[secondaryButton, request.matches.length ? '' : 'flex-1']" @click="step = 'reject'">Reject</button>
        <button
          v-if="request.matches.length"
          type="button"
          :class="[primaryButton, 'bg-primary text-on-primary']"
          :disabled="!ready"
          @click="step = 'approve'"
        >Continue</button>
      </template>
      <template v-else>
        <button type="button" :class="secondaryButton" :disabled="submitting" @click="step = 'choose'">Back</button>
        <button
          v-if="shownStep === 'approve'"
          type="button"
          :class="[primaryButton, 'bg-primary text-on-primary']"
          :disabled="submitting"
          @click="approve"
        >{{ submitting ? 'Linking…' : 'Approve and link' }}</button>
        <button
          v-else
          type="button"
          :class="[primaryButton, 'bg-error text-on-error']"
          :disabled="submitting"
          @click="emit('reject')"
        >{{ submitting ? 'Rejecting…' : 'Reject request' }}</button>
      </template>
    </footer>
  </div>
</template>
