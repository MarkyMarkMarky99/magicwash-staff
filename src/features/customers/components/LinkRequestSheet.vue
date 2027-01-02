<script setup lang="ts">
import DetailOverlay from '@/shared/layouts/DetailOverlay.vue'
import type { ApproveLinkInput, LinkRequestDto } from '@/data/customer-links/customer-links.service'
import { linkDateTime, platformBrand, platformLabel } from '../utils/customer-link'
import LinkRequestDecision from './LinkRequestDecision.vue'
import SocialLogo from './SocialLogo.vue'

withDefaults(defineProps<{
  request: LinkRequestDto | null
  nameOf: (staffId: string) => string
  open?: boolean
  submitting?: boolean
  error?: string
}>(), { open: false, submitting: false, error: '' })

const emit = defineEmits<{
  close: []
  approve: [input: ApproveLinkInput]
  reject: []
}>()
</script>

<template>
  <DetailOverlay :open="open" ariaLabel="Account link request" @close="emit('close')">
    <template #header>
      <div v-if="request" class="flex items-center gap-3 border-b border-outline-variant/30 px-4 pb-3 pr-16">
        <SocialLogo :brand="platformBrand(request.platform)" />
        <div class="min-w-0">
          <h2 class="truncate font-headline text-lg font-bold text-primary">{{ request.name || 'No chat name' }}</h2>
          <p class="font-body text-xs text-on-surface-variant">{{ platformLabel(request.platform) }} · {{ linkDateTime(request.createdAt) }}</p>
          <a :href="`tel:${request.phone}`" class="mt-1 inline-flex items-center gap-1 py-1 font-body text-sm font-bold text-primary">
            <span class="material-symbols-outlined text-[16px]" aria-hidden="true">call</span>
            <span class="underline underline-offset-4">{{ request.phone }}</span>
          </a>
        </div>
      </div>
    </template>
    <LinkRequestDecision
      v-if="request"
      :key="request.id"
      :request="request"
      :name-of="nameOf"
      :submitting="submitting"
      :error="error"
      @approve="emit('approve', $event)"
      @reject="emit('reject')"
    />
  </DetailOverlay>
</template>
