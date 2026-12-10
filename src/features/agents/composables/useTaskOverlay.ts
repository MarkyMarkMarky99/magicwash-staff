import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

export function useTaskOverlay(key: string) {
  const route = useRoute()
  const router = useRouter()
  const id = computed<string | null>(() => {
    const raw = route.query[key]
    const value = Array.isArray(raw) ? raw[0] : raw
    return typeof value === 'string' && value.trim() ? value.trim() : null
  })
  let pushedByUs = false

  watch(id, (current) => {
    if (current === null) pushedByUs = false
  })

  function open(target: string): void {
    if (id.value === target) return
    pushedByUs = true
    void router.push({ query: { ...route.query, [key]: target } })
  }

  function close(): void {
    if (id.value === null) return
    if (pushedByUs) {
      pushedByUs = false
      router.back()
      return
    }
    const query = { ...route.query }
    delete query[key]
    void router.replace({ query })
  }

  return { id, open, close }
}
