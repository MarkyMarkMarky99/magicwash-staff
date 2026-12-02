import { ref } from 'vue'
import { ApiError } from '@/shared/api/api-client'
import { createLaundryTagPrintRequest, printLaundryTags } from '@/data/laundry-tag-prints/laundry-tag-print.service'

export interface OrderIntakeTagPrintNotice {
  tone: 'success' | 'error'
  message: string
}

export function useOrderIntakeTagPrint(customerIndex: () => string | null) {
  const open = ref(false)
  const printing = ref(false)
  const notice = ref<OrderIntakeTagPrintNotice | null>(null)

  function show(): void {
    if (!customerIndex() || printing.value) return
    notice.value = null
    open.value = true
  }

  function close(): void {
    if (!printing.value) open.value = false
  }

  async function print(totalCount: number): Promise<void> {
    const index = customerIndex()
    if (!index || printing.value) return
    printing.value = true
    notice.value = null
    try {
      const result = await printLaundryTags(createLaundryTagPrintRequest(index, totalCount))
      open.value = false
      notice.value = { tone: 'success', message: `Sent ${result.totalCount} ${result.totalCount === 1 ? 'tag' : 'tags'} to ${result.printerName}` }
    } catch (reason) {
      notice.value = {
        tone: 'error',
        message: reason instanceof ApiError && reason.status === 502
          ? 'Could not reach the tag printer. Check the printer.'
          : 'Could not send the print request. Check the printer and try again.',
      }
    } finally {
      printing.value = false
    }
  }

  return { open, printing, notice, show, close, print, dismissNotice: () => { notice.value = null } }
}
