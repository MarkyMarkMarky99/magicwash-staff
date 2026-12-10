<script setup lang="ts">
import { computed, ref } from 'vue'
import type { TeamAgentAssignment } from '@/data/team-agent/team-agent.service'
import BaseBadge from '@/shared/components/BaseBadge.vue'
import BaseSwipeCard from '@/shared/components/BaseSwipeCard.vue'
import ThumbStatusBubble from '@/shared/components/ThumbStatusBubble.vue'
import { assignmentCreatorText, assignmentOrderText } from '@/shared/utils/assignment-display'
import { taskDueParts, taskDuePill, taskState, taskStateLabel, taskStateTone } from '../utils/task-display'

const props = defineProps<{
  task: TeamAgentAssignment
  now: number
  mine: boolean
  canCancel: boolean
  busy: boolean
  error: string | null
  thumb: { url: string | null; count: number } | null
}>()
const emit = defineEmits<{ open: []; done: []; cancel: []; photo: []; opened: []; photoError: [] }>()

type RowAction = 'done' | 'cancel'

const root = ref<HTMLElement | null>(null)
const swipe = ref<{ snapCard: (direction: string) => void } | null>(null)
const suppressTap = ref(false)
let touchStartX = 0
let touchStartY = 0

const isOpen = computed(() => props.task.status === 'open')
const canDone = computed(() => isOpen.value && props.mine)
const cancellable = computed(() => isOpen.value && props.canCancel)
const swipeable = computed(() => canDone.value || cancellable.value)
const state = computed(() => taskState(props.task, props.now))
const stateLabel = computed(() => taskStateLabel(props.task, state.value))
const due = computed(() => taskDueParts(props.task))
const pill = computed(() => taskDuePill(props.task, props.now))
const statusLine = computed(() => (due.value ? `${stateLabel.value} · ${due.value.time}` : stateLabel.value))
const assignee = computed(() => props.task.assigneeName ?? props.task.assigneeStaffId)
const failed = computed(() => props.task.failedDeliveries ?? 0)
const meta = computed(() => {
  const creator = assignmentCreatorText(props.task)
  return [assignmentOrderText(props.task), creator ? `By ${creator}` : ''].filter(Boolean).join(' · ')
})
const framed = computed(() => isOpen.value)
const overdue = computed(() => state.value === 'overdue')
const frameVars = computed(() => ({
  '--task-edge': overdue.value ? 'var(--color-warning)' : 'var(--color-primary)',
  '--task-shade': 'color-mix(in srgb, var(--task-edge) 70%, black)',
}))

function photoTouchStart(event: TouchEvent): void {
  touchStartX = event.touches[0].clientX
  touchStartY = event.touches[0].clientY
}
function photoTouchEnd(event: TouchEvent): void {
  const touch = event.changedTouches[0]
  if (Math.hypot(touch.clientX - touchStartX, touch.clientY - touchStartY) <= 8) event.stopPropagation()
}
function tap(): void {
  if (suppressTap.value) {
    suppressTap.value = false
    return
  }
  emit('open')
}
function trigger(action: RowAction): void {
  swipe.value?.snapCard('none')
  if (action === 'done') emit('done')
  else emit('cancel')
}
function swipedRight(): void {
  if (canDone.value) emit('opened')
  else swipe.value?.snapCard('none')
}
function swipedLeft(): void {
  if (cancellable.value) emit('opened')
  else swipe.value?.snapCard('none')
}
function close(): void {
  swipe.value?.snapCard('none')
}
function contains(target: Node): boolean {
  return root.value?.contains(target) ?? false
}
defineExpose({ close, contains })
</script>

<template>
  <li ref="root" :class="framed ? 'relative rounded-[11px_15px_12px_14px] border-2 border-[color:var(--task-edge)] bg-white shadow-[4px_4px_0_var(--task-shade)] [--task-radius:9px_13px_10px_12px]' : ''" :style="framed ? frameVars : undefined">
    <span v-if="framed && pill" role="timer" class="pointer-events-none absolute -top-3 left-2.5 z-40 inline-flex -rotate-3 items-center gap-1 rounded-[6px_8px_6px_7px] bg-[color:var(--task-edge)] px-[9px] pb-1 pt-[3px] font-headline text-[11px] font-bold leading-[1.1] tabular-nums text-white shadow-[1px_1px_0_var(--task-shade)]">
      <span class="material-symbols-outlined text-[11px] leading-none" aria-hidden="true">{{ overdue ? 'alarm' : 'schedule' }}</span>{{ pill }}
    </span>
    <BaseSwipeCard
      ref="swipe"
      :disabled="busy" :swipeable="swipeable" pressable :right-actions="canDone ? 2 : 0" :left-actions="cancellable ? 2 : 0" :threshold="40"
      class="relative overflow-hidden [border-radius:var(--task-radius,14px)] bg-white shadow-[0_1px_0_color-mix(in_srgb,var(--color-on-surface)_5%,transparent)]"
      @tap="tap"
      @swipe-right="swipedRight"
      @swipe-left="swipedLeft"
    >
      <template v-if="canDone" #right-panel>
        <button type="button" tabindex="-1" class="absolute inset-y-0 left-0 z-10 flex w-40 items-center gap-2 bg-lime px-5 font-label text-[11px] font-bold uppercase text-primary" :aria-label="`Mark task done for ${assignee}`" @click="trigger('done')">
          <span class="material-symbols-outlined text-[26px]" aria-hidden="true">task_alt</span>Done
        </button>
      </template>
      <template v-if="cancellable" #left-panel>
        <button type="button" tabindex="-1" class="absolute inset-y-0 right-0 flex w-36 flex-col items-center justify-center gap-0.5 bg-error pl-4 font-label text-[10px] font-bold uppercase text-on-error" :aria-label="`Cancel task for ${assignee}`" @click="trigger('cancel')">
          <span class="material-symbols-outlined" aria-hidden="true">close</span>Cancel
        </button>
      </template>

      <span v-if="canDone" class="material-symbols-outlined pointer-events-none absolute left-px top-1/2 z-20 -translate-y-1/2 text-[14px] text-primary opacity-30" aria-hidden="true">chevron_right</span>
      <span v-if="cancellable" class="material-symbols-outlined pointer-events-none absolute right-px top-1/2 z-20 -translate-y-1/2 text-[14px] text-primary opacity-30" aria-hidden="true">chevron_left</span>
      <div class="grid grid-cols-[56px_minmax(0,1fr)_56px] items-center gap-2.5 px-3 py-2.5">
        <p class="flex flex-col items-center justify-center self-stretch border-r border-outline-variant pr-2 text-primary">
          <template v-if="due">
            <span class="font-headline text-[36px] font-extrabold leading-none tabular-nums" :aria-label="`Due ${due.date} ${due.month} ${due.time}`">{{ due.date }}</span>
            <span class="mt-1.5 whitespace-nowrap font-label text-xs font-bold leading-none text-on-surface-variant">{{ due.month }}</span>
          </template>
          <span v-else class="font-headline text-[36px] font-extrabold leading-none text-primary" aria-label="No due time">–</span>
        </p>
        <div class="min-w-0">
          <p class="flex items-center gap-1.5 font-body text-sm font-extrabold">
            <span class="truncate">{{ assignee }}</span>
            <BaseBadge v-if="mine" label="You" tone="brand" />
            <BaseBadge v-if="failed > 0" :label="`${failed} failed`" tone="warning" uppercase />
          </p>
          <p class="mt-1 font-label text-[10px] font-extrabold uppercase" :class="taskStateTone(state)">{{ statusLine }}</p>
          <p class="mt-1 line-clamp-2 whitespace-pre-wrap break-words font-body text-xs leading-snug [overflow-wrap:anywhere]">{{ task.detail }}</p>
          <p v-if="meta" class="mt-1 truncate font-label text-[11px] text-on-surface-variant">{{ meta }}</p>
        </div>
        <div class="relative h-14 w-14">
          <button v-if="thumb" type="button" class="grid h-full w-full place-items-center overflow-hidden rounded-[10px] bg-surface-container focus-visible:outline-2 focus-visible:outline-lime" :aria-label="`View task photos for ${assignee}`" @mousedown="suppressTap = true" @touchstart="photoTouchStart" @touchend="photoTouchEnd" @click="suppressTap = false; emit('photo')">
            <img v-if="thumb.url" :src="thumb.url" alt="" class="h-full w-full object-cover" loading="lazy" @error="emit('photoError')" />
            <span v-else class="material-symbols-outlined text-[22px] text-on-surface-variant" aria-hidden="true">image</span>
          </button>
          <span v-else class="grid h-full w-full place-items-center rounded-[10px] bg-surface-container">
            <span class="material-symbols-outlined text-[22px] text-on-surface-variant" aria-hidden="true">assignment</span>
          </span>
          <span v-if="thumb && thumb.count > 1" class="pointer-events-none absolute -bottom-1.5 -left-1.5 grid h-5 min-w-5 place-items-center rounded-full border-2 border-white bg-primary px-1 font-label text-[10px] font-bold leading-none text-white" aria-hidden="true">{{ thumb.count }}</span>
          <ThumbStatusBubble v-if="task.status !== 'cancelled'" :state="task.status === 'done' ? 'done' : 'current'" />
        </div>
      </div>

      <div v-if="swipeable" class="sr-only flex gap-2 focus-within:not-sr-only focus-within:px-3 focus-within:pb-3">
        <button v-if="canDone" type="button" class="h-11 rounded-full bg-primary px-5 font-label text-sm font-bold text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime disabled:opacity-50" :disabled="busy" @click="trigger('done')">Done</button>
        <button v-if="cancellable" type="button" class="h-11 rounded-full border border-outline-variant px-5 font-label text-sm text-on-surface-variant focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime disabled:opacity-50" :disabled="busy" @click="trigger('cancel')">Cancel task</button>
      </div>

      <div v-if="busy" class="absolute inset-0 z-30 flex items-center justify-center gap-2 bg-white/85 font-label text-xs font-bold text-primary" role="status">
        <span class="material-symbols-outlined animate-spin text-[18px]" aria-hidden="true">sync</span>Cancelling…
      </div>
      <div v-else-if="error" class="pointer-events-none absolute inset-0 z-30 flex items-center justify-center gap-2 bg-white/90 px-4 text-center font-label text-xs font-bold text-error" role="alert">
        <span class="material-symbols-outlined shrink-0 text-[18px]" aria-hidden="true">error</span>{{ error }}
      </div>
    </BaseSwipeCard>
  </li>
</template>
