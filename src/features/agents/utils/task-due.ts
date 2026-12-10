import { addSheetDateDays, todaySheetDate } from '@/shared/utils/sheet-date'

const MAX_DUE_DAYS = 60
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^\d{2}:\d{2}$/

export type TaskDueResult = { dueAt: string | null; error: null } | { dueAt: null; error: string }

export function maxTaskDueDate(now: number): string {
  return addSheetDateDays(todaySheetDate(new Date(now)), MAX_DUE_DAYS)
}

export function buildTaskDue(date: string, time: string, now: number): TaskDueResult {
  if (!date && !time) return { dueAt: null, error: null }
  if (!date) return { dueAt: null, error: 'Choose a due date or clear the time.' }
  if (!time) return { dueAt: null, error: 'Choose a due time or clear the date.' }
  if (!DATE_PATTERN.test(date) || !TIME_PATTERN.test(time)) return { dueAt: null, error: 'Enter a valid due date and time.' }
  const dueAt = `${date}T${time}:00+07:00`
  const instant = Date.parse(dueAt)
  if (Number.isNaN(instant)) return { dueAt: null, error: 'Enter a valid due date and time.' }
  if (instant <= now) return { dueAt: null, error: 'The due time must be in the future.' }
  if (instant > Date.parse(`${maxTaskDueDate(now)}T23:59:59+07:00`)) return { dueAt: null, error: `The due time must be within ${MAX_DUE_DAYS} days.` }
  return { dueAt, error: null }
}
