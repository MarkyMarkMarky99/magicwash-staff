<script setup lang="ts">
import { ref } from 'vue'
import type { TaskDraftPhoto } from '../composables/useTaskDraftPhotos'

defineProps<{
  label: string
  photos: readonly TaskDraftPhoto[]
  preparing: boolean
  full: boolean
  error: string | null
  max: number
}>()
const emit = defineEmits<{ camera: []; files: [files: File[]]; remove: [id: string] }>()

const gallery = ref<HTMLInputElement | null>(null)

function chosen(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (files.length) emit('files', files)
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="flex items-baseline justify-between gap-2">
      <p class="font-label text-xs font-bold text-on-surface">{{ label }}</p>
      <p class="font-label text-[11px] text-on-surface-variant tabular-nums">{{ photos.length }} / {{ max }}</p>
    </div>
    <ul v-if="photos.length || preparing" class="flex flex-wrap gap-2">
      <li v-for="photo in photos" :key="photo.id" class="relative h-16 w-16">
        <img :src="photo.preview" alt="Selected photo" class="h-full w-full rounded-lg border-2 border-primary object-cover" />
        <button type="button" class="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-primary text-lime focus-visible:outline-2 focus-visible:outline-lime" aria-label="Remove photo" @click="emit('remove', photo.id)">
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">close</span>
        </button>
      </li>
      <li v-if="preparing" class="grid h-16 w-16 place-items-center rounded-lg border-2 border-dashed border-outline-variant" role="status" aria-label="Preparing photo">
        <span class="material-symbols-outlined animate-spin text-[20px] text-on-surface-variant" aria-hidden="true">sync</span>
      </li>
    </ul>
    <div class="flex gap-2">
      <button type="button" class="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full border-2 border-primary bg-white font-headline text-sm font-bold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime disabled:opacity-35" :disabled="full || preparing" @click="emit('camera')">
        <span class="material-symbols-outlined text-[20px]" aria-hidden="true">photo_camera</span>Camera
      </button>
      <button type="button" class="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full border-2 border-primary bg-white font-headline text-sm font-bold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime disabled:opacity-35" :disabled="full || preparing" @click="gallery?.click()">
        <span class="material-symbols-outlined text-[20px]" aria-hidden="true">photo_library</span>Gallery
      </button>
      <input ref="gallery" type="file" accept="image/*" multiple class="hidden" tabindex="-1" aria-hidden="true" @change="chosen">
    </div>
    <p v-if="error" class="font-body text-xs font-semibold text-error" role="alert">{{ error }}</p>
  </div>
</template>
