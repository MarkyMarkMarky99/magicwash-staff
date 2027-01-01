<script setup lang="ts">
defineProps<{ message: string; tone: 'info' | 'error'; actionLabel?: string }>()
const emit = defineEmits<{ action: [] }>()
</script>

<template>
  <Transition name="move-bar">
    <div
      v-if="message"
      :role="tone === 'error' ? 'alert' : 'status'"
      class="absolute inset-x-4 bottom-[calc(max(1rem,env(safe-area-inset-bottom))+68px)] z-20 flex min-h-12 items-center justify-between gap-3 rounded-[14px] px-3.5 py-1 text-[13px] leading-[1.4]"
      :class="tone === 'error' ? 'bg-error text-on-error' : 'bg-on-surface text-on-primary'"
    >
      <span class="min-w-0">{{ message }}</span>
      <button
        v-if="actionLabel"
        type="button"
        class="min-h-10 shrink-0 px-2 font-bold text-lime focus-visible:outline-2 focus-visible:outline-lime"
        @click="emit('action')"
      >{{ actionLabel }}</button>
    </div>
  </Transition>
</template>

<style scoped>
.move-bar-enter-active,
.move-bar-leave-active {
  transition: opacity 200ms ease, transform 200ms ease;
}

.move-bar-enter-from,
.move-bar-leave-to {
  opacity: 0;
  transform: translateY(12px);
}

@media (prefers-reduced-motion: reduce) {
  .move-bar-enter-active,
  .move-bar-leave-active {
    transition: none;
  }
}
</style>
