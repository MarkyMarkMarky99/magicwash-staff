<script setup lang="ts">
import CloseButton from '@/shared/components/CloseButton.vue'
import DetailOverlay from '@/shared/layouts/DetailOverlay.vue'

defineProps<{
  open: boolean
  title: string
  subtitle?: string
  ariaLabel: string
  busy?: boolean
}>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <DetailOverlay :open="open" :ariaLabel="ariaLabel" size="auto" :close-button="false" :close-on-backdrop="!busy" @close="emit('close')">
    <template #header>
      <header class="pointer-events-none relative -mt-[26px] px-5 pb-2 pr-16">
        <h2 class="break-words font-headline text-[22px] font-extrabold leading-[1.15] text-primary">{{ title }}</h2>
        <p v-if="subtitle" class="mt-1 font-label text-[10px] font-extrabold uppercase leading-[1.3] tracking-[0.06em] text-secondary">{{ subtitle }}</p>
        <CloseButton class="pointer-events-auto absolute -top-1.5 right-4 text-on-surface-variant" @click="emit('close')" />
      </header>
    </template>
    <div class="px-4 pb-1 pt-1.5">
      <slot />
    </div>
    <div v-if="$slots.footer" class="sticky bottom-0 z-10 mt-3 flex gap-2.5 border-t border-outline-variant bg-surface px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">
      <slot name="footer" />
    </div>
  </DetailOverlay>
</template>
