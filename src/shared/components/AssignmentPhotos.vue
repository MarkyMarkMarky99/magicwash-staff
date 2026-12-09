<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { TeamAgentAssignmentPhoto, TeamAgentAssignmentPhotoUrl } from '@shared/ai-gateway/tasks/team-agent'
import { useQueryPhotoRoute } from '@/shared/composables/use-query-photo-route'
import PhotoViewer from './PhotoViewer.vue'

const STAGES = [
  { stage: 'brief', label: 'Brief' },
  { stage: 'proof', label: 'Proof' },
] as const

const EXPIRY_MARGIN_MS = 30_000
const RENEW_INTERVAL_MS = 5_000

const props = defineProps<{
  photos: readonly TeamAgentAssignmentPhoto[]
  resolveUrls: (ids: string[], force?: boolean) => Promise<TeamAgentAssignmentPhotoUrl[]>
}>()

const viewer = useQueryPhotoRoute('assignmentPhoto')
const urls = ref<Record<string, TeamAgentAssignmentPhotoUrl>>({})
const loading = ref(false)
let generation = 0
let lastRenewAt = 0

const idsKey = computed(() => props.photos.map(photo => photo.id).join(','))
const groups = computed(() => STAGES
  .map(({ stage, label }) => ({ stage, label, photos: props.photos.filter(photo => photo.stage === stage) }))
  .filter(group => group.photos.length > 0))
const viewerImages = computed(() => groups.value.flatMap(group => group.photos.flatMap((photo) => {
  const entry = urls.value[photo.id]
  return entry ? [{ id: photo.id, src: entry.url, alt: photoLabel(photo, group.label) }] : []
})))
const activePhoto = computed(() => {
  const id = viewer.openPhotoId.value
  return id !== null && viewerImages.value.some(image => image.id === id) ? id : null
})

function photoLabel(photo: TeamAgentAssignmentPhoto, stageLabel: string): string {
  return photo.caption ? `${stageLabel} photo: ${photo.caption}` : `${stageLabel} photo`
}

function expired(id: string): boolean {
  const entry = urls.value[id]
  return !entry || !(Date.parse(entry.expiresAt) - Date.now() > EXPIRY_MARGIN_MS)
}

async function load(force = false): Promise<void> {
  const ids = props.photos.map(photo => photo.id)
  if (!ids.length) return
  const run = ++generation
  loading.value = true
  try {
    const rows = await props.resolveUrls(ids, force)
    if (run === generation) urls.value = Object.fromEntries(rows.map(row => [row.id, row]))
  } catch {
    if (run === generation) urls.value = {}
  } finally {
    if (run === generation) loading.value = false
  }
}

function renewAfterFailure(): void {
  if (loading.value || Date.now() - lastRenewAt < RENEW_INTERVAL_MS) return
  lastRenewAt = Date.now()
  void load(true)
}

async function open(id: string): Promise<void> {
  if (expired(id)) await load(true)
  if (urls.value[id]) viewer.open(id)
}

watch(idsKey, () => { void load() }, { immediate: true })
</script>

<template>
  <div v-if="photos.length" class="flex flex-wrap gap-x-4 gap-y-2">
    <section v-for="group in groups" :key="group.stage" :aria-label="`${group.label} photos`">
      <p class="mb-1 font-label text-[10px] font-extrabold uppercase tracking-[0.08em] text-on-surface-variant">{{ group.label }}</p>
      <ul class="flex flex-wrap gap-1.5">
        <li v-for="photo in group.photos" :key="photo.id">
          <button
            type="button"
            class="grid h-16 w-16 place-items-center overflow-hidden rounded-lg border-2 border-primary bg-surface-container focus-visible:outline-2 focus-visible:outline-lime"
            :class="loading && !urls[photo.id] ? 'animate-pulse motion-reduce:animate-none' : ''"
            :aria-label="`View ${photoLabel(photo, group.label)}`"
            @click="open(photo.id)"
          >
            <img v-if="urls[photo.id]" :src="urls[photo.id]!.url" alt="" class="h-full w-full object-cover" loading="lazy" decoding="async" @error="renewAfterFailure">
            <span v-else-if="!loading" class="material-symbols-outlined text-[22px] text-on-surface-variant" aria-hidden="true">broken_image</span>
          </button>
        </li>
      </ul>
    </section>
    <PhotoViewer v-if="activePhoto" :images="viewerImages" :active-id="activePhoto" @change="viewer.open($event, true)" @close="viewer.close" />
  </div>
</template>
