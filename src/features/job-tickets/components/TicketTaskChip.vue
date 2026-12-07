<script setup lang="ts">
defineProps<{ label: string | null }>()
</script>

<template>
  <span v-if="label" class="absolute bottom-2 left-2 max-w-[calc(100%-3.5rem)] truncate rounded-full bg-surface/90 px-2 py-0.5 font-label text-[10px] font-semibold leading-4 text-on-surface" :title="label">{{ label }}</span>
</template>
