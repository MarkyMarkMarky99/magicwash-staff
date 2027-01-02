<script setup lang="ts">
import { computed } from 'vue'
import BaseBadge from '@/shared/components/BaseBadge.vue'
import type { LinkRequestDto } from '@/data/customer-links/customer-links.service'
import { linkDateTime, platformBrand, platformLabel } from '../utils/customer-link'
import SocialLogo from './SocialLogo.vue'

const props = defineProps<{ request: LinkRequestDto }>()
const emit = defineEmits<{ select: [] }>()

const matchLabel = computed(() => {
  const count = props.request.matches.length
  if (!count) return 'No match'
  return count === 1 ? '1 match' : `${count} matches`
})
</script>

<template>
  <div class="flex items-center gap-2 px-4 py-3" :data-request-id="request.id">
    <button
      type="button"
      class="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
      @click="emit('select')"
    >
      <SocialLogo :brand="platformBrand(request.platform)" />
      <span class="flex min-w-0 flex-1 flex-col items-start gap-1">
        <span class="max-w-full truncate font-headline text-sm font-bold text-on-surface">{{ request.name || 'No chat name' }}</span>
        <span class="max-w-full truncate font-body text-xs text-on-surface-variant">{{ platformLabel(request.platform) }} · {{ linkDateTime(request.createdAt) }}</span>
        <BaseBadge :label="matchLabel" :tone="request.matches.length ? 'accent' : 'warning'" :uppercase="true" />
      </span>
    </button>
    <a
      :href="`tel:${request.phone}`"
      class="flex h-10 shrink-0 items-center gap-1 rounded-full bg-primary/10 px-3 font-body text-xs font-bold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
      :aria-label="`Call ${request.phone}`"
    >
      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">call</span>
      {{ request.phone }}
    </a>
  </div>
</template>
