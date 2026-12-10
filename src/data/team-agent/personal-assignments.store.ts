import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  cancelAssignment,
  completeAssignment,
  createAssignment,
  fetchPersonalAssignments,
  type CompletePersonalAssignmentInput,
  type CreatePersonalAssignmentInput,
  type TeamAgentAssignment,
  type TeamAgentAssignmentStatus,
} from './team-agent.service'

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : 'Something went wrong. Try again.'
}

export const usePersonalAssignmentsStore = defineStore('personal-assignments', () => {
  const items = ref<TeamAgentAssignment[]>([])
  const loading = ref(false)
  const hasLoaded = ref(false)
  const error = ref<string | null>(null)
  const cancellingId = ref<string | null>(null)
  const cancelError = ref<string | null>(null)
  let currentFilter: { status: TeamAgentAssignmentStatus, staffId?: string } | undefined
  let loadSequence = 0
  let lastWriteSequence = 0
  let generation = 0

  async function load(status: TeamAgentAssignmentStatus, staffId?: string): Promise<void> {
    if (currentFilter?.status !== status || currentFilter.staffId !== staffId) {
      currentFilter = { status, staffId }
      items.value = []
      hasLoaded.value = false
    }
    const filter = currentFilter
    const sequence = ++loadSequence
    const isLatestLoad = () => sequence === loadSequence && filter === currentFilter
    loading.value = true
    error.value = null
    try {
      const rows = await fetchPersonalAssignments(status, staffId)
      if (!isLatestLoad() || sequence <= lastWriteSequence) return
      items.value = rows
      hasLoaded.value = true
    } catch (reason) {
      if (!isLatestLoad() || sequence <= lastWriteSequence) return
      error.value = errorMessage(reason)
    } finally {
      if (isLatestLoad()) {
        loading.value = false
        if (sequence <= lastWriteSequence && !hasLoaded.value) void load(status, staffId)
      }
    }
  }

  function applyWrite(assignment: TeamAgentAssignment): TeamAgentAssignment {
    lastWriteSequence = loadSequence
    const previous = items.value.find(item => item.id === assignment.id)
    if (previous?.version != null && assignment.version != null && previous.version > assignment.version) return previous

    const updated = { ...assignment, failedDeliveries: previous?.failedDeliveries ?? 0 }
    const matchesStaff = !currentFilter?.staffId || updated.assigneeStaffId === currentFilter.staffId
    const matchesStatus = !currentFilter || currentFilter.status === 'all' || updated.status === currentFilter.status
    if (matchesStaff && matchesStatus) {
      items.value = previous
        ? items.value.map(item => item.id === updated.id ? updated : item)
        : [updated, ...items.value]
    } else if (previous) {
      items.value = items.value.filter(item => item.id !== updated.id)
    }
    return updated
  }

  async function create(input: CreatePersonalAssignmentInput): Promise<TeamAgentAssignment> {
    const startedIn = generation
    const assignment = await createAssignment(input)
    return startedIn === generation ? applyWrite(assignment) : assignment
  }

  async function complete(id: string, input: CompletePersonalAssignmentInput): Promise<TeamAgentAssignment> {
    const startedIn = generation
    const assignment = await completeAssignment(id, input)
    return startedIn === generation ? applyWrite(assignment) : assignment
  }

  async function cancel(id: string): Promise<boolean> {
    if (cancellingId.value !== null) return false
    const startedIn = generation
    cancellingId.value = id
    cancelError.value = null
    try {
      const updated = await cancelAssignment(id)
      if (startedIn === generation) applyWrite(updated)
      return true
    } catch (reason) {
      if (startedIn === generation) cancelError.value = errorMessage(reason)
      return false
    } finally {
      if (startedIn === generation) cancellingId.value = null
    }
  }

  function reset(): void {
    generation += 1
    loadSequence += 1
    currentFilter = undefined
    items.value = []
    loading.value = false
    hasLoaded.value = false
    error.value = null
    cancellingId.value = null
    cancelError.value = null
  }

  return { items, loading, hasLoaded, error, cancellingId, cancelError, load, create, complete, cancel, reset }
})
