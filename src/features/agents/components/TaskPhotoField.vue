<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import PhotoCapturePanel from '@/shared/components/PhotoCapturePanel.vue'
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

const menuOpen = ref(false)
const root = ref<HTMLElement | null>(null)
const library = ref<HTMLInputElement | null>(null)

function outside(event: PointerEvent): void {
  if (event.target instanceof Node && root.value?.contains(event.target)) return
  menuOpen.value = false
}
function escape(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !menuOpen.value) return
  event.stopPropagation()
  menuOpen.value = false
}
function openCamera(): void {
  menuOpen.value = false
  emit('camera')
}
function openLibrary(): void {
  menuOpen.value = false
  library.value?.click()
}
function chosen(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (files.length) emit('files', files)
}

watch(menuOpen, (isOpen) => {
  if (isOpen) document.addEventListener('pointerdown', outside, true)
  else document.removeEventListener('pointerdown', outside, true)
})
onUnmounted(() => document.removeEventListener('pointerdown', outside, true))
</script>

<template>
  <div class="flex flex-col gap-3" role="group" :aria-label="label">
    <div ref="root" class="relative" @keydown="escape">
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
          <button type="button" class="flex h-full w-full flex-col items-center justify-center gap-1 rounded-[18px] border-2 border-dashed border-outline-variant font-label text-xs font-bold text-primary focus-visible:outline-2 focus-visible:outline-lime disabled:opacity-35" :disabled="preparing" aria-label="Add photo" aria-haspopup="true" :aria-expanded="menuOpen" @click="menuOpen = !menuOpen">
            <span class="material-symbols-outlined text-[24px]" aria-hidden="true">add_a_photo</span>Add
          </button>
        </li>
      </ul>
      <PhotoCapturePanel v-else photo-url="" :uploading="false" title="No photo yet" hint="Optional. Tap to add one." alt="" tappable aria-label="Add photo" aria-haspopup="true" :aria-expanded="menuOpen" @capture="menuOpen = !menuOpen" />
      <div v-if="menuOpen" class="absolute left-1/2 top-1/2 z-20 grid w-60 -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 border-primary bg-white p-1.5 shadow-lg">
        <button type="button" class="flex min-h-11 items-center gap-2.5 rounded-[10px] px-3 text-left font-headline text-sm font-bold text-primary hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-lime" @click="openCamera">
          <span class="material-symbols-outlined text-[20px]" aria-hidden="true">photo_camera</span>Take photo
        </button>
        <button type="button" class="flex min-h-11 items-center gap-2.5 rounded-[10px] px-3 text-left font-headline text-sm font-bold text-primary hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-lime" @click="openLibrary">
          <span class="material-symbols-outlined text-[20px]" aria-hidden="true">photo_library</span>Photo library
        </button>
      </div>
      <input ref="library" type="file" accept="image/*" multiple class="hidden" tabindex="-1" aria-hidden="true" @change="chosen">
    </div>
    <p v-if="error" class="font-body text-xs font-semibold text-error" role="alert">{{ error }}</p>
  </div>
</template>
