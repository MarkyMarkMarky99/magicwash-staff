<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { registerTelegramStaffSchema } from '@contracts/customer-links/customer-links-api.schema'
import FormInput from '@/shared/components/FormInput.vue'
import FormPicker from '@/shared/components/FormPicker.vue'
import InlineNotice from '@/shared/components/InlineNotice.vue'
import ListContainer from '@/shared/components/ListContainer.vue'
import type { RegisterTelegramStaffInput } from '@/data/customer-links/customer-links.service'

const props = withDefaults(defineProps<{
  staffOptions: { value: string; label: string; description: string }[]
  staffLoading?: boolean
  staffError?: string
  submitting?: boolean
  error?: string
  success?: string
  savedCount?: number
}>(), { staffLoading: false, staffError: '', submitting: false, error: '', success: '', savedCount: 0 })

const emit = defineEmits<{ submit: [input: RegisterTelegramStaffInput] }>()

const telegramUserId = ref('')
const staffId = ref('')
const payload = computed(() => registerTelegramStaffSchema.safeParse({
  telegramUserId: telegramUserId.value.trim(),
  staffId: staffId.value,
}))

watch(() => props.savedCount, () => {
  telegramUserId.value = ''
  staffId.value = ''
})

function submit() {
  if (payload.value.success && !props.submitting) emit('submit', payload.value.data)
}
</script>

<template>
  <ListContainer title="Telegram approvers" icon="send" count-label="" collapsible default-collapsed>
    <form class="flex flex-col gap-4 px-4 py-4" @submit.prevent="submit">
      <p class="font-body text-xs text-on-surface-variant">Register a colleague who may decide these requests from Telegram.</p>
      <FormInput
        id="telegram-user-id"
        label="Telegram ID"
        inputmode="numeric"
        autocomplete="off"
        placeholder="Numbers only"
        :model-value="telegramUserId"
        @update:model-value="telegramUserId = $event"
      />
      <FormPicker
        id="telegram-staff-id"
        label="Staff"
        placeholder="Select staff"
        search-placeholder="Search staff"
        empty-text="No eligible staff"
        :model-value="staffId"
        :options="staffOptions"
        :loading="staffLoading"
        :error="staffError"
        @update:model-value="staffId = $event"
      />
      <InlineNotice v-if="error" tone="error" size="sm">{{ error }}</InlineNotice>
      <InlineNotice v-if="success" tone="success" size="sm">{{ success }}</InlineNotice>
      <button
        type="submit"
        class="min-h-11 rounded-full bg-primary px-4 py-2 font-body text-sm font-bold text-on-primary disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
        :disabled="!payload.success || submitting"
      >{{ submitting ? 'Saving…' : 'Register approver' }}</button>
    </form>
  </ListContainer>
</template>
