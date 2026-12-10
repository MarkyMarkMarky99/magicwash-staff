import type { TeamAgentAssignment } from '@/data/team-agent/team-agent.service'
import { assignmentDue, assignmentOverdue } from '@/shared/utils/assignment-display'
import { addSheetDateDays, formatSheetDateTime, normalizeSheetDate, sheetTimestampMs, todaySheetDate } from '@/shared/utils/sheet-date'

export type TaskState = 'due' | 'overdue' | 'done' | 'cancelled'

export interface TaskDueParts {
  time: string
  day: string
}

export interface TaskLogLine {
  title: string
  note: string
  who: string
  at: string
}

const STATE_LABELS: Record<TaskState, string> = { due: 'Due', overdue: 'Overdue', done: 'Done', cancelled: 'Cancelled' }
const STATE_TONES: Record<TaskState, string> = {
  due: 'text-secondary',
  overdue: 'text-warning',
  done: 'text-success',
  cancelled: 'text-on-surface-variant',
}

export function taskState(task: Pick<TeamAgentAssignment, 'status' | 'dueAt'>, now: number): TaskState {
  if (task.status === 'done') return 'done'
  if (task.status === 'cancelled') return 'cancelled'
  return assignmentOverdue(task, now) ? 'overdue' : 'due'
}

export function taskStateLabel(task: Pick<TeamAgentAssignment, 'status' | 'dueAt'>, state: TaskState): string {
  return state === 'due' && !task.dueAt ? 'Open' : STATE_LABELS[state]
}

export function taskStateTone(state: TaskState): string {
  return STATE_TONES[state]
}

export function taskDueParts(task: Pick<TeamAgentAssignment, 'dueAt'>, now: number): TaskDueParts | null {
  const due = assignmentDue(task)
  if (!due) return null
  const date = normalizeSheetDate(task.dueAt)
  const today = todaySheetDate(new Date(now))
  const day = date === today ? 'Today' : date === addSheetDateDays(today, 1) ? 'Tomorrow' : `${due.day} ${due.month}`
  return { time: due.time, day }
}

export function formatTaskTime(value: string | null | undefined): string {
  if (!value) return ''
  return formatSheetDateTime(value).replace(/:\d{2}$/, '')
}

function dueMs(task: Pick<TeamAgentAssignment, 'dueAt'>): number | null {
  return task.dueAt ? sheetTimestampMs(task.dueAt) : null
}

export function compareOpenTasks(a: TeamAgentAssignment, b: TeamAgentAssignment): number {
  const first = dueMs(a)
  const second = dueMs(b)
  if (first === null && second === null) return 0
  if (first === null) return 1
  if (second === null) return -1
  return first - second
}

function lastLogMs(task: TeamAgentAssignment): number {
  return task.log.reduce((latest, entry) => Math.max(latest, sheetTimestampMs(entry.at) ?? 0), 0)
}

export function compareClosedTasks(a: TeamAgentAssignment, b: TeamAgentAssignment): number {
  return lastLogMs(b) - lastLogMs(a)
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function describeTaskLog(entry: TeamAgentAssignment['log'][number]): TaskLogLine {
  const change = entry.change.trim()
  const lower = change.toLowerCase()
  const who = text(entry.by.name) || text(entry.by.staffId) || text(entry.by.agentId)
  const at = formatTaskTime(entry.at)
  if (lower === 'done' || lower.startsWith('done:')) {
    return { title: 'Done', note: change.slice(5).replace(/^:\s*/, '').trim(), who, at }
  }
  if (lower.startsWith('cancel')) return { title: 'Cancelled', note: change.replace(/^cancel(?:led)?:?\s*/i, '').trim(), who, at }
  if (lower.startsWith('creat') || lower.startsWith('assign')) return { title: 'Created', note: '', who, at }
  return { title: change || 'Updated', note: '', who, at }
}
