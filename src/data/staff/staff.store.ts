import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { listStaff, listStaffDirectory, type StaffDirectoryEntry, type StaffDto } from './staff.service'

/**
 * Two independent parts. The directory (`GET /staff/directory`: names, roles, recipients) is open to
 * every role and loads on its own. The roster (`GET /staff`: full rows) contains full Staff records and is
 * loaded only where the role may read it.
 */
export const useStaffStore = defineStore('staff', () => {
  const items = ref<StaffDto[]>([])
  const directory = ref(new Map<string, StaffDirectoryEntry>())
  const loading = ref(false)
  const error = ref<string | null>(null)
  const loaded = ref(false)
  const directoryLoading = ref(false)
  const directoryError = ref<string | null>(null)
  const directoryLoaded = ref(false)
  let rosterRequestId = 0
  let directoryRequestId = 0

  const people = computed(() => [...directory.value.values()])

  /** Always re-reads the directory. Needs no roster access. */
  async function loadDirectory(): Promise<void> {
    const id = ++directoryRequestId
    directoryLoading.value = true
    directoryError.value = null
    try {
      const rows = await listStaffDirectory()
      if (id !== directoryRequestId) return
      directory.value = new Map(rows.map((row) => [row.staffId, row]))
      directoryLoaded.value = true
    } catch {
      if (id !== directoryRequestId) return
      directoryError.value = 'ไม่สามารถโหลดรายชื่อพนักงานได้'
    } finally {
      if (id === directoryRequestId) directoryLoading.value = false
    }
  }

  /** Always re-reads the roster. Call only where the role may `GET /staff`. */
  async function loadRoster(): Promise<void> {
    const id = ++rosterRequestId
    loading.value = true
    error.value = null
    try {
      const roster = await listStaff()
      if (id !== rosterRequestId) return
      items.value = roster
      loaded.value = true
    } catch {
      if (id !== rosterRequestId) return
      error.value = 'ไม่สามารถโหลดรายชื่อพนักงานได้'
    } finally {
      if (id === rosterRequestId) loading.value = false
    }
  }

  function nameOf(value: string | null | undefined): string {
    if (value == null) return ''
    return items.value.find((item) => item.staffId === value)?.name
      ?? directory.value.get(value)?.name
      ?? value
  }

  function upsert(row: StaffDto): void {
    items.value = items.value.some((item) => item.staffId === row.staffId)
      ? items.value.map((item) => (item.staffId === row.staffId ? row : item))
      : [...items.value, row]
  }

  function reset(): void {
    rosterRequestId += 1
    directoryRequestId += 1
    items.value = []
    directory.value = new Map()
    loaded.value = false
    loading.value = false
    error.value = null
    directoryLoaded.value = false
    directoryLoading.value = false
    directoryError.value = null
  }

  return {
    items, people, loading, error, loaded, directoryLoading, directoryError, directoryLoaded,
    loadDirectory, loadRoster, nameOf, upsert, reset,
  }
})
