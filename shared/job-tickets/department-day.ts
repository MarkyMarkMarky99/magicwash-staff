type DayFilter = 'ALL' | 'PENDING' | 'IN PROGRESS' | 'COMPLETED'

type DayTicket = {
  status: string | null | undefined
  dueDate: string | null
  startedAt: string | null
  completedAt: string | null
  deletedAt?: string | null
}

export function packDate(dueDate: string | null): string | null {
  if (!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return null
  const date = new Date(`${dueDate}T00:00:00Z`)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dueDate) return null
  date.setUTCDate(date.getUTCDate() - 1)
  return date.getUTCFullYear() < 0 ? null : date.toISOString().slice(0, 10)
}

export function ticketMatchesDay(ticket: DayTicket, filter: DayFilter, date: string): boolean {
  const { status, dueDate, startedAt, completedAt, deletedAt } = ticket
  if (deletedAt || (status !== 'Pending' && status !== 'In Progress' && status !== 'Completed')) return false

  switch (filter) {
    case 'PENDING': return status === 'Pending' && packDate(dueDate) === date
    case 'IN PROGRESS': return status === 'In Progress' && startedAt === date
    case 'COMPLETED': return status === 'Completed' && completedAt === date
    case 'ALL': return packDate(dueDate) === date || (status !== 'Pending' && startedAt === date) || completedAt === date
  }
}
