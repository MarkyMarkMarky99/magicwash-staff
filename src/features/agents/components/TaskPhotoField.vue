<script setup lang="ts">
import { ref } from 'vue'
import PhotoCapturePanel from '@/shared/components/PhotoCapturePanel.vue'
import StickerFab from '@/shared/components/StickerFab.vue'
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
  <div class="flex flex-col gap-3" role="group" :aria-label="label">
    <ul v-if="photos.length || preparing" class="grid grid-cols-3 gap-2.5">
      <li v-for="photo in photos" :key="photo.id" class="relative aspect-square">
        <img :src="photo.preview" alt="Selected photo" class="h-full w-full rounded-[18px] object-cover" />
        <button type="button" class="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-primary text-lime focus-visible:outline-2 focus-visible:outline-lime" aria-label="Remove photo" @click="emit('remove', photo.id)">
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">close</span>
        </button>
      </li>
      <li v-if="preparing" class="grid aspect-square place-items-center rounded-[18px] border-2 border-dashed border-outline-variant" role="status" aria-label="Preparing photo">
        <span class="material-symbols-outlined animate-spin text-[24px] text-on-surface-variant" aria-hidden="true">sync</span>
      </li>
      <li v-if="!full" class="aspect-square">
        <button type="button" class="flex h-full w-full flex-col items-center justify-center gap-1 rounded-[18px] border-2 border-dashed border-outline-variant font-label text-xs font-bold text-primary focus-visible:outline-2 focus-visible:outline-lime disabled:opacity-35" :disabled="preparing" aria-label="Add photo" @click="emit('camera')">
          <span class="material-symbols-outlined text-[24px]" aria-hidden="true">add_a_photo</span>Add
        </button>
      </li>
    </ul>
    <PhotoCapturePanel v-else photo-url="" :uploading="false" title="No photo yet" hint="Optional. Tap to take one." alt="" tappable @capture="emit('camera')" />
    <div class="flex items-center justify-end gap-3 pr-1">
      <p class="mr-auto font-label text-[11px] tabular-nums text-on-surface-variant">{{ photos.length }} / {{ max }}</p>
      <button type="button" class="font-label text-xs font-bold text-primary underline focus-visible:outline-2 focus-visible:outline-lime disabled:opacity-35" :disabled="full || preparing" @click="gallery?.click()">From gallery</button>
      <StickerFab size="field" label="Photo" aria-label="Take photo" :disabled="full || preparing" @click="emit('camera')">
        <span class="material-symbols-outlined text-[20px] leading-none" aria-hidden="true">photo_camera</span>
      </StickerFab>
      <input ref="gallery" type="file" accept="image/*" multiple class="hidden" tabindex="-1" aria-hidden="true" @change="chosen">
    </div>
    <p v-if="error" class="font-body text-xs font-semibold text-error" role="alert">{{ error }}</p>
  </div>
</template>
