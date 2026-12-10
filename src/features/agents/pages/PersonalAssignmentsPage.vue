<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import type { LocationQueryRaw } from 'vue-router'
import { useRoute, useRouter } from 'vue-router'
import { isEmployeeRole } from '@contracts/staff/staff-api.schema'
import ListPageLayout from '@/shared/layouts/ListPageLayout.vue'
import ConfirmOverlay from '@/shared/layouts/ConfirmOverlay.vue'
import ListContainer from '@/shared/components/ListContainer.vue'
import GenericTabs from '@/shared/components/GenericTabs.vue'
import PullToRefresh from '@/shared/components/PullToRefresh.vue'
import InlineNotice from '@/shared/components/InlineNotice.vue'
import PhotoViewer from '@/shared/components/PhotoViewer.vue'
import StickerFab from '@/shared/components/StickerFab.vue'
import { useAuthStore } from '@/data/auth/auth.store'
import { useStaffStore } from '@/data/staff/staff.store'
import { usePersonalAssignmentsStore } from '@/data/team-agent/personal-assignments.store'
import type { TeamAgentAssignment } from '@/data/team-agent/team-agent.service'
import { useTaskOverlay } from '../composables/useTaskOverlay'
import { useTaskPhotos } from '../composables/useTaskPhotos'
import { compareClosedTasks, compareOpenTasks, taskState } from '../utils/task-display'
import TaskDetailSheet from '../components/TaskDetailSheet.vue'
import TaskDoneSheet from '../components/TaskDoneSheet.vue'
import TaskNewSheet from '../components/TaskNewSheet.vue'
import TaskRow from '../components/TaskRow.vue'
import TaskSection from '../components/TaskSection.vue'
import TaskStaffFilter from '../components/TaskStaffFilter.vue'

type TabKey = 'open' | 'done' | 'all'

interface SectionView {
  key: 'open' | 'done' | 'cancelled'
  title: string
  subtitle: string
  empty: string
  collapsible: boolean
  tasks: TeamAgentAssignment[]
}

const TAB_KEYS: readonly TabKey[] = ['open', 'done', 'all']
const REFRESH_MS = 30_000
const ROW_ERROR_MS = 6_000

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const staff = useStaffStore()
const store = usePersonalAssignmentsStore()
const { isAdmin, role, status: authStatus } = storeToRefs(auth)
const { items, loading, hasLoaded, error, cancellingId } = storeToRefs(store)

const detail = useTaskOverlay('task')
const doneOverlay = useTaskOverlay('done')
const newOverlay = useTaskOverlay('new')
const photos = useTaskPhotos(items)

const now = ref(Date.now())
const sheetSaving = ref(false)
const cancelTarget = ref<TeamAgentAssignment | null>(null)
const errorMessage = ref<string | null>(null)
const rowErrors = ref(new Map<string, string>())
const rowErrorTimers = new Map<string, ReturnType<typeof setTimeout>>()
const rowHandles = new Map<string, { close: () => void; contains: (target: Node) => boolean }>()
let openRowId: string | null = null
let timer: ReturnType<typeof setInterval> | undefined

const canView = computed(() => isAdmin.value || isEmployeeRole(role.value))
const viewerId = computed(() => auth.staff?.staffId ?? null)
const activeTab = computed<TabKey>(() => {
  const raw = route.query.tab
  const first = Array.isArray(raw) ? raw[0] : raw
  return TAB_KEYS.find(key => key === first) ?? 'open'
})
const staffFilter = computed<string | null>(() => {
  if (!isAdmin.value) return null
  const raw = route.query.staff
  const first = Array.isArray(raw) ? raw[0] : raw
  return typeof first === 'string' && first.trim() ? first.trim() : null
})
const staffOptions = computed(() => staff.people
  .filter(person => person.active && person.role !== null)
  .map(person => ({ staffId: person.staffId, name: person.name }))
  .sort((a, b) => a.name.localeCompare(b.name)))
const filterLabel = computed(() => staffFilter.value ? staff.nameOf(staffFilter.value) : 'Everyone')

const openTasks = computed(() => items.value.filter(task => task.status === 'open').sort(compareOpenTasks))
const doneTasks = computed(() => items.value.filter(task => task.status === 'done').sort(compareClosedTasks))
const cancelledTasks = computed(() => items.value.filter(task => task.status === 'cancelled').sort(compareClosedTasks))
const tabs = computed(() => [
  { key: 'open', label: 'Open', count: openTasks.value.length },
  { key: 'done', label: 'Done', count: doneTasks.value.length },
  { key: 'all', label: 'All', count: items.value.length },
])
const sections = computed<SectionView[]>(() => {
  const tab = activeTab.value
  const list: SectionView[] = []
  if (tab !== 'done') {
    list.push({ key: 'open', title: 'Open', subtitle: 'Soonest due first', empty: 'No open tasks.', collapsible: false, tasks: openTasks.value })
  }
  if (tab === 'done' || (tab === 'all' && doneTasks.value.length)) {
    list.push({ key: 'done', title: 'Done', subtitle: 'Newest first', empty: 'No finished tasks.', collapsible: tab === 'all', tasks: doneTasks.value })
  }
  if (tab === 'all' && cancelledTasks.value.length) {
    list.push({ key: 'cancelled', title: 'Cancelled', subtitle: 'Cancelled by an admin', empty: '', collapsible: true, tasks: cancelledTasks.value })
  }
  return list
})
const showPlaceholder = computed(() => !hasLoaded.value && !items.value.length && (loading.value || Boolean(error.value)))
const notice = computed(() => errorMessage.value ?? (showPlaceholder.value ? null : error.value))
const detailTask = computed(() => items.value.find(task => task.id === detail.id.value))
const doneTask = computed(() => items.value.find(task => task.id === doneOverlay.id.value))
const writing = computed(() => cancellingId.value !== null || sheetSaving.value)
const viewerOpen = computed(() => photos.activePhoto.value !== null && detail.id.value === null)

function isMine(task: TeamAgentAssignment): boolean {
  return viewerId.value !== null && task.assigneeStaffId === viewerId.value
}

function changeTab(key: string): void {
  if (!TAB_KEYS.includes(key as TabKey)) return
  const query: LocationQueryRaw = { ...route.query }
  if (key === 'open') delete query.tab
  else query.tab = key
  void router.replace({ query })
}

function changeStaff(staffId: string | null): void {
  const query: LocationQueryRaw = { ...route.query }
  if (staffId) query.staff = staffId
  else delete query.staff
  void router.replace({ query })
}

function loadList(): Promise<void> {
  return store.load('all', staffFilter.value ?? undefined)
}

function refresh(): void {
  now.value = Date.now()
  if (!store.loading && !writing.value) void loadList()
}

function refreshVisible(): void {
  if (document.visibilityState === 'visible') refresh()
}

async function refreshList(): Promise<void> {
  now.value = Date.now()
  await loadList()
}

function setRowError(id: string, text: string | null): void {
  clearTimeout(rowErrorTimers.get(id))
  rowErrorTimers.delete(id)
  const next = new Map(rowErrors.value)
  if (text) {
    next.set(id, text)
    rowErrorTimers.set(id, setTimeout(() => setRowError(id, null), ROW_ERROR_MS))
  } else {
    next.delete(id)
  }
  rowErrors.value = next
}

function showRowError(id: string, text: string): void {
  if (sections.value.some(section => section.tasks.some(task => task.id === id))) setRowError(id, text)
  else errorMessage.value = text
}

function bindRow(id: string, handle: unknown): void {
  if (handle) rowHandles.set(id, handle as { close: () => void; contains: (target: Node) => boolean })
  else rowHandles.delete(id)
}

function rowOpened(id: string): void {
  if (openRowId && openRowId !== id) rowHandles.get(openRowId)?.close()
  openRowId = id
}

function closeOpenRow(event: PointerEvent): void {
  const handle = openRowId ? rowHandles.get(openRowId) : undefined
  if (!handle || (event.target instanceof Node && handle.contains(event.target))) return
  handle.close()
  openRowId = null
}

async function confirmCancel(): Promise<void> {
  const task = cancelTarget.value
  if (!task || cancellingId.value !== null) return
  errorMessage.value = null
  setRowError(task.id, null)
  const cancelled = await store.cancel(task.id)
  cancelTarget.value = null
  if (cancelled) return
  const message = store.cancelError ?? 'Could not cancel the task. The list was reloaded.'
  await loadList()
  if (items.value.find(item => item.id === task.id)?.status === 'cancelled') return
  showRowError(task.id, message)
}

function doneSaved(): void {
  doneOverlay.close()
}

async function doneConflict(taskId: string, message: string): Promise<void> {
  doneOverlay.close()
  await loadList()
  showRowError(taskId, message)
}

function newSaved(): void {
  newOverlay.close()
}

function backgroundReload(): void {
  void loadList()
}

watch([authStatus, canView], () => {
  if (authStatus.value !== 'loading' && !canView.value) void router.replace({ name: 'agent-list' })
}, { immediate: true })

watch(canView, () => {
  if (canView.value) void loadList()
}, { immediate: true })

watch(staffFilter, () => {
  if (canView.value) void loadList()
})

watch([doneTask, viewerId], () => {
  const task = doneTask.value
  if (task && !isMine(task)) doneOverlay.close()
})

onMounted(() => {
  if (isAdmin.value && !staff.directoryLoaded) void staff.loadDirectory()
  timer = setInterval(refresh, REFRESH_MS)
  document.addEventListener('visibilitychange', refreshVisible)
  document.addEventListener('pointerdown', closeOpenRow, true)
})

onUnmounted(() => {
  clearInterval(timer)
  for (const pending of rowErrorTimers.values()) clearTimeout(pending)
  document.removeEventListener('visibilitychange', refreshVisible)
  document.removeEventListener('pointerdown', closeOpenRow, true)
  store.reset()
})
</script>

<template>
  <ListPageLayout v-if="canView">
    <template #filters>
      <GenericTabs :tabs="tabs" :active-key="activeTab" @select="changeTab" />
    </template>

    <div v-if="notice || (isAdmin && staff.directoryError)" class="space-y-2 px-4 pt-3">
      <InlineNotice v-if="notice" tone="error" size="sm" :dismissible="Boolean(errorMessage)" @dismiss="errorMessage = null">{{ notice }}</InlineNotice>
      <InlineNotice v-if="isAdmin && staff.directoryError" tone="warning" size="sm">Could not load staff names.</InlineNotice>
    </div>

    <ListContainer
      v-if="showPlaceholder"
      title="Tasks"
      icon="assignment"
      count-label="tasks"
      :loading="loading"
      :skeleton-rows="3"
      skeleton-avatar-class="h-14 w-14"
      :error="error"
      :refresh="refreshList"
    >
      <template #error>
        <div class="px-4 py-6 text-center">
          <p role="alert" class="text-sm text-error">{{ error }}</p>
          <button type="button" class="mt-3 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime" @click="refreshList()">Try again</button>
        </div>
      </template>
    </ListContainer>

    <PullToRefresh v-else inline :refresh="refreshList">
      <div class="bg-surface pb-4">
        <TaskSection
          v-for="(section, index) in sections"
          :key="section.key"
          :title="section.title"
          :subtitle="section.subtitle"
          :collapsible="section.collapsible"
          :framed="section.key === 'open' && section.tasks.some(task => taskState(task, now) === 'overdue')"
        >
          <template v-if="index === 0 && isAdmin" #action>
            <StickerFab size="sm" label="New" aria-label="New task" :disabled="sheetSaving" @click="newOverlay.open('1')">
              <span class="material-symbols-outlined text-[22px]" aria-hidden="true">add_task</span>
            </StickerFab>
          </template>
          <TaskRow
            v-for="task in section.tasks"
            :key="task.id"
            :ref="(handle) => bindRow(task.id, handle)"
            :task="task"
            :now="now"
            :mine="isMine(task)"
            :can-cancel="isAdmin"
            :busy="cancellingId === task.id"
            :error="rowErrors.get(task.id) ?? null"
            :thumb="photos.thumb(task)"
            @open="detail.open(task.id)"
            @done="doneOverlay.open(task.id)"
            @cancel="cancelTarget = task"
            @photo="photos.open(task)"
            @photo-error="photos.renew()"
            @opened="rowOpened(task.id)"
          />
          <li v-if="!section.tasks.length && section.empty" class="px-1 py-4 text-sm italic text-on-surface-variant">{{ section.empty }}</li>
        </TaskSection>
      </div>
    </PullToRefresh>
    <div class="h-12" aria-hidden="true" />

    <TaskStaffFilter v-if="isAdmin" :staff-id="staffFilter" :options="staffOptions" :label="filterLabel" @select="changeStaff" />

    <TaskDetailSheet v-if="detailTask" :open="true" :task="detailTask" :now="now" @close="detail.close" />
    <TaskDoneSheet
      v-if="doneTask"
      :task="doneTask"
      @close="doneOverlay.close"
      @saved="doneSaved"
      @conflict="doneConflict(doneTask.id, $event)"
      @ambiguous="backgroundReload"
      @saving="sheetSaving = $event"
    />
    <TaskNewSheet
      v-if="newOverlay.id.value && isAdmin"
      :staff="staffOptions"
      @close="newOverlay.close"
      @saved="newSaved"
      @conflict="backgroundReload"
      @ambiguous="backgroundReload"
      @saving="sheetSaving = $event"
    />
    <PhotoViewer v-if="viewerOpen && photos.activePhoto.value" :images="photos.viewerImages.value" :active-id="photos.activePhoto.value" @change="photos.viewer.open($event, true)" @close="photos.viewer.close" />

    <ConfirmOverlay
      :open="cancelTarget !== null"
      title="Cancel this task?"
      :description="cancelTarget ? `${cancelTarget.assigneeName ?? cancelTarget.assigneeStaffId}: ${cancelTarget.detail}` : ''"
      @close="cancelTarget = null"
      @confirm="confirmCancel"
    >
      <template #footer>
        <footer class="flex flex-none flex-col gap-2 px-5 pb-5 pt-4">
          <button type="submit" class="h-[46px] rounded-full bg-error px-4 font-body text-sm font-extrabold text-on-error focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime disabled:opacity-50" :disabled="cancellingId !== null">{{ cancellingId !== null ? 'Cancelling…' : 'Cancel task' }}</button>
          <button type="button" class="h-[46px] rounded-full border-[1.5px] border-outline-variant bg-white px-4 font-body text-sm font-extrabold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime" @click="cancelTarget = null">Keep</button>
        </footer>
      </template>
    </ConfirmOverlay>
  </ListPageLayout>
</template>
