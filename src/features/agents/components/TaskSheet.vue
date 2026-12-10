<script setup lang="ts">
import CloseButton from '@/shared/components/CloseButton.vue'
import ConfirmOverlay from '@/shared/layouts/ConfirmOverlay.vue'

const props = defineProps<{
  open: boolean
  title: string
  description?: string
  ariaLabel: string
  busy?: boolean
}>()
const emit = defineEmits<{ close: [] }>()

function close(): void {
  if (!props.busy) emit('close')
}
</script>

<template>
  <ConfirmOverlay :open="open" :title="title" :description="description" :aria-label="ariaLabel" @close="close">
    <template #header-action><CloseButton class="absolute right-4 top-3 text-on-surface-variant" @click="close" /></template>
    <div class="task-sheet-content">
      <slot />
    </div>
    <template #footer>
      <footer v-if="$slots.footer" class="flex flex-none gap-2.5 border-t border-outline-variant px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">
        <slot name="footer" />
      </footer>
      <div v-else class="flex-none pb-[env(safe-area-inset-bottom)]" />
    </template>
  </ConfirmOverlay>
</template>

<style scoped>
:global([data-overlay-frame]:has(.task-sheet-content)) {
  align-items: flex-end;
  padding: 0;
}

:global([data-overlay-panel]:has(.task-sheet-content)) {
  height: calc(100% - 30px);
  max-width: 100% !important;
  border-radius: 28px 28px 0 0;
  outline: none;
}

:global([data-overlay-panel]:has(.task-sheet-content) form) {
  flex: 1;
  background: var(--color-surface);
}

:global([data-overlay-panel]:has(.task-sheet-content) form > header) {
  padding: 18px 20px 8px;
}

:global([data-overlay-panel]:has(.task-sheet-content) h2) {
  font-size: 22px;
  font-weight: 800;
  line-height: 1.15;
  overflow-wrap: anywhere;
}

:global([data-overlay-panel]:has(.task-sheet-content) form > .no-scrollbar) {
  min-height: 0;
  flex: 1;
  padding: 4px 16px 18px;
}
</style>
