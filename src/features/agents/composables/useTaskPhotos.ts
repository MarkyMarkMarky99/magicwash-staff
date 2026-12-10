import { computed, onUnmounted, ref, watch, type Ref } from 'vue'
import { resolveAssignmentPhotoUrls } from '@/data/team-agent/assignment-photo-urls'
import type { TeamAgentAssignment, TeamAgentAssignmentPhotoUrl } from '@/data/team-agent/team-agent.service'
import { useQueryPhotoRoute } from '@/shared/composables/use-query-photo-route'

const RENEW_INTERVAL_MS = 5_000

export function useTaskPhotos(tasks: Ref<readonly TeamAgentAssignment[]>) {
  const viewer = useQueryPhotoRoute('assignmentPhoto')
  const urls = ref<Record<string, TeamAgentAssignmentPhotoUrl>>({})
  let lastRenewAt = 0
  let alive = true

  const briefIds = computed(() => tasks.value.flatMap((task) => {
    const photo = task.photos.find(item => item.stage === 'brief')
    return photo ? [photo.id] : []
  }))
  const briefKey = computed(() => briefIds.value.join(','))
  const ownerOf = (photoId: string) => tasks.value.find(task => task.photos.some(photo => photo.id === photoId))
  const viewerImages = computed(() => {
    const id = viewer.openPhotoId.value
    const owner = id ? ownerOf(id) : undefined
    return (owner?.photos ?? []).flatMap((photo) => {
      const entry = urls.value[photo.id]
      return entry ? [{ id: photo.id, src: entry.url, alt: `${photo.stage === 'brief' ? 'Brief' : 'Proof'} photo` }] : []
    })
  })
  const activePhoto = computed(() => {
    const id = viewer.openPhotoId.value
    return id !== null && viewerImages.value.some(image => image.id === id) ? id : null
  })

  async function load(ids: string[], force = false): Promise<void> {
    if (!ids.length) return
    try {
      const rows = await resolveAssignmentPhotoUrls(ids, force)
      if (alive) urls.value = { ...urls.value, ...Object.fromEntries(rows.map(row => [row.id, row])) }
    } catch {
      return
    }
  }

  function renew(): void {
    if (Date.now() - lastRenewAt < RENEW_INTERVAL_MS) return
    lastRenewAt = Date.now()
    void load(briefIds.value, true)
  }

  function thumb(task: TeamAgentAssignment): { url: string | null; count: number } | null {
    const first = task.photos.find(photo => photo.stage === 'brief')
    return first ? { url: urls.value[first.id]?.url ?? null, count: task.photos.length } : null
  }

  function open(task: TeamAgentAssignment): void {
    const first = task.photos.find(photo => photo.stage === 'brief') ?? task.photos[0]
    if (!first) return
    void load(task.photos.map(photo => photo.id))
    viewer.open(first.id)
  }

  watch(briefKey, () => { void load(briefIds.value) }, { immediate: true })
  watch([viewer.openPhotoId, tasks], () => {
    const id = viewer.openPhotoId.value
    const owner = id ? ownerOf(id) : undefined
    if (owner && owner.photos.some(photo => !urls.value[photo.id])) void load(owner.photos.map(photo => photo.id))
  }, { immediate: true })
  onUnmounted(() => { alive = false })

  return { thumb, open, renew, activePhoto, viewerImages, viewer }
}
