<script setup lang="ts">
import { computed } from 'vue'
import type { TeamAgentAssignment } from '@/data/team-agent/team-agent.service'
import { resolveAssignmentPhotoUrls } from '@/data/team-agent/assignment-photo-urls'
import AssignmentPhotos from '@/shared/components/AssignmentPhotos.vue'
import { assignmentCreatorText, assignmentDue, assignmentOrderText } from '@/shared/utils/assignment-display'
import { describeTaskLog, taskState, taskStateLabel } from '../utils/task-display'
import TaskSheet from './TaskSheet.vue'

const props = defineProps<{
  open: boolean
  task: TeamAgentAssignment
  now: number
}>()
const emit = defineEmits<{ close: [] }>()

const assignee = computed(() => props.task.assigneeName ?? props.task.assigneeStaffId)
const state = computed(() => taskState(props.task, props.now))
const stateLabel = computed(() => taskStateLabel(props.task, state.value))
const logLines = computed(() => props.task.log.map(describeTaskLog))
const created = computed(() => logLines.value.find(line => line.title === 'Created') ?? logLines.value[0] ?? null)
const dueText = computed(() => {
  const due = assignmentDue(props.task)
  return due ? `${due.day} ${due.month} ${due.year} ${due.time}` : null
})
const facts = computed(() => [
  { label: 'Assignee', value: assignee.value },
  { label: 'Due', value: dueText.value },
  { label: 'Order', value: assignmentOrderText(props.task).replace(/^Order /, '') || null },
  { label: 'Created by', value: assignmentCreatorText(props.task) || null },
  { label: 'Created', value: created.value?.at || null, wide: true },
])
</script>

<template>
  <TaskSheet :open="open" :title="assignee" :description="stateLabel" :ariaLabel="`Task details for ${assignee}`" @close="emit('close')">
    <p class="whitespace-pre-wrap break-words rounded-2xl bg-white px-3.5 py-3 font-body text-sm leading-snug [overflow-wrap:anywhere]">{{ task.detail }}</p>
    <dl class="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-outline-variant">
      <div v-for="fact in facts" :key="fact.label" class="min-w-0 bg-white px-[13px] py-[11px]" :class="{ 'col-span-2': fact.wide }">
        <dt class="font-label text-[10px] font-extrabold uppercase leading-[1.2] tracking-[0.08em] text-on-surface-variant">{{ fact.label }}</dt>
        <dd class="mt-1 break-words font-headline text-base font-extrabold leading-[1.25] tabular-nums text-primary" :class="{ 'text-on-surface-variant opacity-70': fact.value === null }">{{ fact.value ?? '–' }}</dd>
      </div>
    </dl>
    <section v-if="task.photos.length" class="mt-4" aria-label="Photos">
      <AssignmentPhotos :photos="task.photos" :resolve-urls="resolveAssignmentPhotoUrls" />
    </section>
    <section class="mt-4" aria-label="History">
      <p class="font-label text-[10px] font-extrabold uppercase tracking-[0.08em] text-on-surface-variant">History</p>
      <ol v-if="logLines.length" class="mt-2 grid gap-2">
        <li v-for="(line, index) in logLines" :key="index" class="rounded-xl bg-white px-3 py-2.5">
          <p class="flex items-baseline justify-between gap-2 font-headline text-sm font-extrabold text-primary">
            <span>{{ line.title }}</span>
            <span class="font-label text-[11px] font-medium tabular-nums text-on-surface-variant">{{ line.at }}</span>
          </p>
          <p v-if="line.who" class="mt-0.5 font-label text-[11px] text-on-surface-variant">{{ line.who }}</p>
          <p v-if="line.note" class="mt-1 whitespace-pre-wrap break-words font-body text-[13px] leading-snug [overflow-wrap:anywhere]">{{ line.note }}</p>
        </li>
      </ol>
      <p v-else class="mt-2 font-body text-[13px] italic text-on-surface-variant">No history recorded.</p>
    </section>
  </TaskSheet>
</template>
