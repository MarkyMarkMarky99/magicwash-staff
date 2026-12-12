<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { TeamAgentAssignment } from '@/data/team-agent/team-agent.service'
import { usePersonalAssignmentsStore } from '@/data/team-agent/personal-assignments.store'
import CameraOverlay from '@/shared/components/CameraOverlay.vue'
import InlineNotice from '@/shared/components/InlineNotice.vue'
import { useTaskDraftPhotos, MAX_TASK_PHOTOS } from '../composables/useTaskDraftPhotos'
import { useTaskOverlay } from '../composables/useTaskOverlay'
import { useTaskSubmit } from '../composables/useTaskSubmit'
import TaskPhotoField from './TaskPhotoField.vue'
import TaskSheet from './TaskSheet.vue'
import TaskTabField from './TaskTabField.vue'

const MAX_NOTE = 1000

const props = defineProps<{ task: TeamAgentAssignment }>()
const emit = defineEmits<{
  close: []
  saved: []
  conflict: [message: string]
  ambiguous: []
  saving: [saving: boolean]
}>()

const store = usePersonalAssignmentsStore()
const shoot = useTaskOverlay('shoot')
const submitter = useTaskSubmit()
const draftPhotos = useTaskDraftPhotos()
const note = ref('')
let sent: { note?: string; photos?: { data: string }[] } | null = null
let settled = false

const { saving, locked, notice } = submitter
const cameraOpen = computed(() => shoot.id.value === 'proof')
const sheetOpen = computed(() => !cameraOpen.value)
const blocked = computed(() => saving.value || draftPhotos.preparing.value)
const noticeTone = computed(() => (locked.value ? 'warning' : 'error'))

function setNote(value: string): void {
  note.value = value.slice(0, MAX_NOTE)
}

function close(): void {
  if (saving.value) return
  emit('close')
}

async function capture(file: File): Promise<void> {
  shoot.close()
  await draftPhotos.add([file])
}

function buildPayload(): { note?: string; photos?: { data: string }[] } {
  if (locked.value && sent) return sent
  const trimmed = note.value.trim()
  const photos = draftPhotos.payload()
  sent = { ...(trimmed ? { note: trimmed } : {}), ...(photos ? { photos } : {}) }
  return sent
}

async function submit(): Promise<void> {
  if (blocked.value) return
  const payload = buildPayload()
  const result = await submitter.run(requestId => store.complete(props.task.id, { requestId, ...payload }))
  if (result.kind === 'success') {
    settled = true
    emit('saved')
  } else if (result.kind === 'failed' && result.outcome === 'conflict') {
    settled = true
    emit('conflict', result.message)
  } else if (result.kind === 'failed' && result.outcome === 'ambiguous') {
    emit('ambiguous')
  }
}

watch(saving, value => emit('saving', value), { immediate: true })
watch(() => props.task.status, (status) => {
  if (status === 'open' || saving.value || settled) return
  settled = true
  if (status === 'done' && locked.value) emit('saved')
  else emit('conflict', status === 'done' ? 'This task is already done.' : 'This task was cancelled.')
})
</script>

<template>
  <TaskSheet :open="sheetOpen" title="Mark task done" description="Add a note or a photo of the finished work if you have one. Both are optional." ariaLabel="Mark task done" :busy="saving" @close="close">
    <fieldset class="flex min-w-0 flex-col gap-4 border-0 p-0" :disabled="locked || saving">
      <TaskPhotoField
        label="Proof photos" :photos="draftPhotos.photos.value" :preparing="draftPhotos.preparing.value" :full="draftPhotos.full.value"
        :error="draftPhotos.error.value" :max="MAX_TASK_PHOTOS"
        @camera="shoot.open('proof')" @files="draftPhotos.add($event)" @remove="draftPhotos.remove($event)"
      />
      <div>
        <p class="font-label text-xs font-bold text-on-surface">Task</p>
        <p class="mt-1.5 whitespace-pre-wrap break-words rounded-xl bg-white px-3 py-2.5 font-body text-sm leading-snug [overflow-wrap:anywhere]">{{ task.detail }}</p>
      </div>
      <div class="flex flex-col gap-1.5">
        <TaskTabField label="Note (optional)" for-id="task-done-note">
          <textarea id="task-done-note" :value="note" placeholder="What was done?" @input="setNote(($event.target as HTMLTextAreaElement).value)" />
        </TaskTabField>
        <p class="text-right font-label text-[11px] tabular-nums text-on-surface-variant">{{ note.length }} / {{ MAX_NOTE }}</p>
      </div>
    </fieldset>
    <InlineNotice v-if="notice" :tone="noticeTone" size="sm" class="mt-4">{{ notice }}</InlineNotice>
    <template #footer>
      <button type="button" class="h-[52px] flex-1 rounded-full border-2 border-primary bg-white font-headline font-bold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime disabled:opacity-35" :disabled="saving" @click="close">Discard</button>
      <button type="button" class="h-[52px] flex-1 rounded-full bg-primary font-headline font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime disabled:opacity-35" :disabled="blocked" @click="submit">{{ saving ? 'Saving…' : locked ? 'Retry' : 'Done' }}</button>
    </template>
  </TaskSheet>
  <CameraOverlay :open="cameraOpen" @close="shoot.close" @capture="capture" />
</template>
