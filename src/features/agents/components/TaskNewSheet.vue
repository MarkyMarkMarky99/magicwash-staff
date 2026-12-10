<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { usePersonalAssignmentsStore } from '@/data/team-agent/personal-assignments.store'
import CameraOverlay from '@/shared/components/CameraOverlay.vue'
import FormPicker from '@/shared/components/FormPicker.vue'
import InlineNotice from '@/shared/components/InlineNotice.vue'
import { todaySheetDate } from '@/shared/utils/sheet-date'
import { useTaskDraftPhotos, MAX_TASK_PHOTOS } from '../composables/useTaskDraftPhotos'
import { useTaskOverlay } from '../composables/useTaskOverlay'
import { useTaskSubmit } from '../composables/useTaskSubmit'
import { buildTaskDue, maxTaskDueDate } from '../utils/task-due'
import TaskPhotoField from './TaskPhotoField.vue'
import TaskSheet from './TaskSheet.vue'
import TaskTabField from './TaskTabField.vue'
import type { TaskStaffOption } from './TaskStaffFilter.vue'

const MAX_DETAIL = 1000

interface NewTaskPayload {
  assigneeStaffId: string
  detail: string
  dueAt: string | null
  photos?: { data: string }[]
}

const props = defineProps<{ staff: readonly TaskStaffOption[] }>()
const emit = defineEmits<{
  close: []
  saved: []
  ambiguous: []
  conflict: []
  saving: [saving: boolean]
}>()

const store = usePersonalAssignmentsStore()
const shoot = useTaskOverlay('shoot')
const submitter = useTaskSubmit()
const draftPhotos = useTaskDraftPhotos()
const assignee = ref('')
const detail = ref('')
const dueDate = ref('')
const dueTime = ref('')
const dueError = ref<string | null>(null)
const now = ref(Date.now())
let sent: NewTaskPayload | null = null

const { saving, locked, notice } = submitter
const cameraOpen = computed(() => shoot.id.value === 'brief')
const sheetOpen = computed(() => !cameraOpen.value)
const options = computed(() => props.staff.map(person => ({ value: person.staffId, label: person.name })))
const ready = computed(() => Boolean(assignee.value) && Boolean(detail.value.trim()))
const blocked = computed(() => saving.value || draftPhotos.preparing.value || (!locked.value && !ready.value))
const noticeTone = computed(() => (locked.value ? 'warning' : 'error'))
const hasDue = computed(() => Boolean(dueDate.value || dueTime.value))

function setDetail(value: string): void {
  detail.value = value.slice(0, MAX_DETAIL)
}

function clearDue(): void {
  dueDate.value = ''
  dueTime.value = ''
  dueError.value = null
}

function close(): void {
  if (saving.value) return
  emit('close')
}

async function capture(file: File): Promise<void> {
  shoot.close()
  await draftPhotos.add([file])
}

function buildPayload(): NewTaskPayload | null {
  if (locked.value && sent) return sent
  now.value = Date.now()
  const due = buildTaskDue(dueDate.value, dueTime.value, now.value)
  dueError.value = due.error
  if (due.error) return null
  const photos = draftPhotos.payload()
  sent = {
    assigneeStaffId: assignee.value,
    detail: detail.value.trim(),
    dueAt: due.dueAt,
    ...(photos ? { photos } : {}),
  }
  return sent
}

async function submit(): Promise<void> {
  if (blocked.value) return
  const payload = buildPayload()
  if (!payload) return
  const result = await submitter.run(requestId => store.create({ requestId, ...payload }))
  if (result.kind === 'success') emit('saved')
  else if (result.kind === 'failed' && result.outcome === 'conflict') emit('conflict')
  else if (result.kind === 'failed' && result.outcome === 'ambiguous') emit('ambiguous')
}

watch(saving, value => emit('saving', value), { immediate: true })
</script>

<template>
  <TaskSheet :open="sheetOpen" title="New task" description="Choose who does it and write what to do. A photo is optional." ariaLabel="New task" :busy="saving" @close="close">
    <fieldset class="flex min-w-0 flex-col gap-4 border-0 p-0" :disabled="locked || saving">
      <TaskPhotoField
        label="Brief photos" :photos="draftPhotos.photos.value" :preparing="draftPhotos.preparing.value" :full="draftPhotos.full.value"
        :error="draftPhotos.error.value" :max="MAX_TASK_PHOTOS"
        @camera="shoot.open('brief')" @files="draftPhotos.add($event)" @remove="draftPhotos.remove($event)"
      />
      <TaskTabField label="Assignee">
        <FormPicker id="task-new-assignee" label="Assignee" :model-value="assignee" :options="options" placeholder="Choose staff" search-placeholder="Search staff" empty-text="No active staff." @update:model-value="assignee = $event" />
      </TaskTabField>
      <div class="flex flex-col gap-1.5">
        <TaskTabField label="Task" for-id="task-new-detail">
          <textarea id="task-new-detail" :value="detail" placeholder="What needs to be done?" @input="setDetail(($event.target as HTMLTextAreaElement).value)" />
        </TaskTabField>
        <p class="text-right font-label text-[11px] tabular-nums text-on-surface-variant">{{ detail.length }} / {{ MAX_DETAIL }}</p>
      </div>
      <div class="flex flex-col gap-1.5">
        <div class="grid grid-cols-2 gap-4">
          <TaskTabField label="Due date (optional)" for-id="task-new-date" :invalid="Boolean(dueError)">
            <input id="task-new-date" v-model="dueDate" type="date" :min="todaySheetDate()" :max="maxTaskDueDate(now)">
          </TaskTabField>
          <TaskTabField label="Due time" for-id="task-new-time" :invalid="Boolean(dueError)">
            <input id="task-new-time" v-model="dueTime" type="time">
          </TaskTabField>
        </div>
        <p v-if="dueError" class="font-body text-xs font-semibold text-error" role="alert">{{ dueError }}</p>
        <button v-if="hasDue" type="button" class="self-start font-label text-xs font-bold text-primary underline focus-visible:outline-2 focus-visible:outline-lime" @click="clearDue">Clear due time</button>
      </div>
    </fieldset>
    <InlineNotice v-if="notice" :tone="noticeTone" size="sm" class="mt-4">{{ notice }}</InlineNotice>
    <template #footer>
      <button type="button" class="h-[52px] flex-1 rounded-full border-2 border-primary bg-white font-headline font-bold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime disabled:opacity-35" :disabled="saving" @click="close">Discard</button>
      <button type="button" class="h-[52px] flex-1 rounded-full bg-primary font-headline font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime disabled:opacity-35" :disabled="blocked" @click="submit">{{ saving ? 'Saving…' : locked ? 'Retry' : 'Assign' }}</button>
    </template>
  </TaskSheet>
  <CameraOverlay :open="cameraOpen" @close="shoot.close" @capture="capture" />
</template>
