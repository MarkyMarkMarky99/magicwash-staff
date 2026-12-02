import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { canSaveGarment } from '@/shared/utils/garment-registration'
import { feedback } from '@/shared/utils/scan-feedback'
import { checkIntakeTag } from '@/features/orders/utils/order-intake-scan'

const NO_TAGS: ReadonlySet<string> = new Set()
const WARNING_MS = 3000

export function useOrderIntakeGarmentCapture(
  draftTags: () => ReadonlySet<string>,
  onGarment: (tag: string, file: File) => void,
) {
  const tag = ref<string | null>(null)
  const photo = shallowRef<File | null>(null)
  const warning = ref<string | null>(null)
  const resetVersion = ref(0)
  let warningTimer: number | null = null

  const canAdd = computed(() => canSaveGarment(tag.value, photo.value, draftTags(), NO_TAGS))

  function setWarning(message: string | null): void {
    if (warningTimer !== null) window.clearTimeout(warningTimer)
    warningTimer = null
    warning.value = message
    if (message === null) return
    warningTimer = window.setTimeout(() => {
      warning.value = null
      warningTimer = null
    }, WARNING_MS)
  }

  function reset(): void {
    tag.value = null
    photo.value = null
    setWarning(null)
    resetVersion.value += 1
  }

  function acceptTag(value: string): void {
    const checked = checkIntakeTag(value, draftTags())
    if ('warning' in checked) {
      if (checked.discard) reset()
      setWarning(checked.warning)
      feedback('failure')
      return
    }
    setWarning(null)
    feedback('success')
    tag.value = checked.tag
  }

  function setPhoto(file: File): void {
    photo.value = file
    setWarning(null)
  }

  watch(canAdd, (ready) => {
    if (!ready || !tag.value || !photo.value) return
    const addedTag = tag.value
    const addedFile = photo.value
    reset()
    onGarment(addedTag, addedFile)
  }, { flush: 'sync' })

  onScopeDispose(() => {
    if (warningTimer !== null) window.clearTimeout(warningTimer)
  })

  return { tag, photo, warning, resetVersion, acceptTag, setPhoto, reset, clearTag: () => { tag.value = null } }
}
