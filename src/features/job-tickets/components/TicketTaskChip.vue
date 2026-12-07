<script setup lang="ts">
defineProps<{ label: string | null }>()
</script>

<template>
  <span v-if="label" class="absolute inset-x-1 bottom-1 line-clamp-2 break-words rounded-[3px] bg-surface/90 px-1.5 py-0.5 font-label text-[10px] font-semibold leading-[13px] text-on-surface" :title="label">{{ label }}</span>
</template>
