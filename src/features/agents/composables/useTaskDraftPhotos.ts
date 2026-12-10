import { computed, ref } from 'vue'
import { prepareAssignmentPhoto } from '@/utils/prepare-assignment-photo'

export const MAX_TASK_PHOTOS = 3
const PHOTO_ERROR = 'That photo is too large or could not be read. Choose a different one.'
const LIMIT_ERROR = `Up to ${MAX_TASK_PHOTOS} photos.`

export interface TaskDraftPhoto {
  id: string
  data: string
  preview: string
}

export function useTaskDraftPhotos() {
  const photos = ref<TaskDraftPhoto[]>([])
  const preparing = ref(false)
  const error = ref<string | null>(null)
  let pending = 0

  const full = computed(() => photos.value.length + pending >= MAX_TASK_PHOTOS)

  async function add(files: readonly File[]): Promise<void> {
    error.value = null
    const room = MAX_TASK_PHOTOS - photos.value.length - pending
    if (files.length > room) error.value = LIMIT_ERROR
    for (const file of files.slice(0, Math.max(0, room))) {
      pending += 1
      preparing.value = true
      try {
        const data = await prepareAssignmentPhoto(file)
        photos.value = [...photos.value, { id: crypto.randomUUID(), data, preview: `data:image/jpeg;base64,${data}` }]
      } catch {
        error.value = PHOTO_ERROR
      } finally {
        pending -= 1
        preparing.value = pending > 0
      }
    }
  }

  function remove(id: string): void {
    photos.value = photos.value.filter(photo => photo.id !== id)
    error.value = null
  }

  function payload(): { data: string }[] | undefined {
    return photos.value.length ? photos.value.map(photo => ({ data: photo.data })) : undefined
  }

  return { photos, preparing, error, full, add, remove, payload }
}
