import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getActiveOrders, type ActiveOrderDto } from './active-order.service'

export const useActiveOrderStore = defineStore('active-orders', () => {
  const orders = ref<ActiveOrderDto[] | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  let requestSequence = 0

  async function load(): Promise<void> {
    const sequence = ++requestSequence
    loading.value = true
    try {
      const result = await getActiveOrders()
      if (sequence === requestSequence) {
        orders.value = result
        error.value = null
      }
    } catch (reason) {
      if (sequence === requestSequence) {
        error.value = reason instanceof Error && reason.message ? reason.message : 'Could not load active orders'
      }
    } finally {
      if (sequence === requestSequence) loading.value = false
    }
  }

  return { orders, loading, error, load }
})
