import { nextTick, ref, type Directive } from 'vue'
import Sortable, { type SortableEvent } from 'sortablejs'
import type { AppointmentListDto } from '@/data/appointments/appointment.service'
import { isSameOrder } from '../utils/appointment-order'

type TimeSlot = AppointmentListDto['timeSlot']

export interface AppointmentDrop {
  appointmentId: string
  fromSlot: TimeSlot
  toSlot: TimeSlot
  fromIds: string[]
  toIds: string[]
}

interface AppointmentDragOptions {
  canLift: () => boolean
  onLift: (item: HTMLElement) => void
  onDrop: (drop: AppointmentDrop) => void
}

const HOLD_MS = 350
const CANCEL_MOVEMENT_PX = 9
const ITEM = '[data-appointment-id]'
const BLOCKED_STATE = '.swiped-left, .swiped-right, .cursor-wait'

function idsIn(list: HTMLElement): string[] {
  return Array.from(list.querySelectorAll<HTMLElement>(`:scope > ${ITEM}`), (item) => item.dataset.appointmentId!)
}

function layoutTop(item: HTMLElement, scroller: HTMLElement): number {
  let top = -scroller.scrollTop
  for (let element: Element | null = item; element instanceof HTMLElement && element !== scroller; element = element.offsetParent) {
    top += element.offsetTop
  }
  return top
}

export function useAppointmentDrag({ canLift, onLift, onDrop }: AppointmentDragOptions) {
  const lifted = ref(false)
  const instances = new Map<HTMLElement, Sortable>()
  let originalNext: ChildNode | null = null
  let originalIds: string[] = []

  function preventWhileLifted(event: Event) {
    if (lifted.value && event.cancelable) event.preventDefault()
  }

  async function keepInPlace(scroller: HTMLElement, appointmentId: string, top: number) {
    await nextTick()
    const item = scroller.querySelector<HTMLElement>(`[data-appointment-id="${CSS.escape(appointmentId)}"]`)
    if (item) scroller.scrollTop += layoutTop(item, scroller) - top
  }

  function lift(event: SortableEvent, scroller: HTMLElement) {
    const { item, from } = event
    const top = layoutTop(item, scroller)
    originalNext = item.nextSibling
    originalIds = idsIn(from)
    lifted.value = true
    onLift(item)
    navigator.vibrate?.(15)
    void keepInPlace(scroller, item.dataset.appointmentId!, top)
  }

  function release(event: SortableEvent, scroller: HTMLElement) {
    if (!lifted.value) return
    const top = layoutTop(event.item, scroller)
    lifted.value = false
    void keepInPlace(scroller, event.item.dataset.appointmentId!, top)
  }

  function drop(event: SortableEvent) {
    const { item, from, to } = event
    const toIds = idsIn(to)
    from.insertBefore(item, originalNext?.parentNode === from ? originalNext : null)
    // Sortable swallows the next click after a fallback drag, and a touch drag produces none.
    setTimeout(() => document.documentElement.click())

    const type = (event as SortableEvent & { originalEvent?: Event }).originalEvent?.type
    if (type === 'pointercancel' || type === 'touchcancel') return
    const fromSlot = from.dataset.slot as TimeSlot
    const toSlot = to.dataset.slot as TimeSlot
    if (fromSlot === toSlot && isSameOrder(originalIds, toIds)) return
    onDrop({ appointmentId: item.dataset.appointmentId!, fromSlot, toSlot, fromIds: originalIds, toIds })
  }

  const vReorderList: Directive<HTMLElement> = {
    mounted(list) {
      const scroller = list.closest('main')!
      scroller.addEventListener('touchmove', preventWhileLifted, { capture: true, passive: false })
      scroller.addEventListener('contextmenu', preventWhileLifted, { capture: true })
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

      instances.set(list, Sortable.create(list, {
        group: 'appointment-schedule',
        draggable: ITEM,
        direction: 'vertical',
        forceFallback: true,
        fallbackOnBody: true,
        delay: HOLD_MS,
        touchStartThreshold: CANCEL_MOVEMENT_PX,
        animation: reducedMotion ? 0 : 150,
        chosenClass: 'reorder-chosen',
        ghostClass: 'reorder-ghost',
        fallbackClass: 'reorder-fallback',
        scroll: scroller,
        forceAutoScrollFallback: true,
        bubbleScroll: false,
        scrollSensitivity: 96,
        scrollSpeed: 12,
        preventOnFilter: false,
        filter: (_event: Event, item: HTMLElement | null) => !item
          || !canLift()
          || item.dataset.locked === 'true'
          || item.querySelector(BLOCKED_STATE) !== null,
        onChoose: (event) => lift(event, scroller),
        onUnchoose: (event) => release(event, scroller),
        onEnd: drop,
      }))
    },
    unmounted(list) {
      instances.get(list)?.destroy()
      instances.delete(list)
      if (instances.size === 0) {
        lifted.value = false
        document.querySelectorAll('body > .reorder-fallback').forEach((ghost) => ghost.remove())
      }
    },
  }

  return { lifted, vReorderList }
}
