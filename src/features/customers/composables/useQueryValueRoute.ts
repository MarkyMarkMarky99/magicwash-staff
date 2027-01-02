import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

export function useQueryValueRoute(key: string) {
  const route = useRoute()
  const router = useRouter()
  const value = computed(() => {
    const raw = route.query[key]
    return (Array.isArray(raw) ? raw[0] : raw) || null
  })
  let pushedByUs = false

  watch(value, (next) => {
    if (next === null) pushedByUs = false
  })

  function open(next: string) {
    if (value.value === next) return
    const location = { query: { ...route.query, [key]: next } }
    if (value.value !== null) {
      void router.replace(location)
      return
    }
    pushedByUs = true
    void router.push(location)
  }

  function close() {
    if (value.value === null) return
    if (pushedByUs) {
      pushedByUs = false
      router.back()
      return
    }
    const query = { ...route.query }
    delete query[key]
    void router.replace({ query })
  }

  return { value, open, close }
}
