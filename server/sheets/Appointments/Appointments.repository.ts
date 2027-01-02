import { z } from 'zod'
import { appointmentsDbContract, appointmentsRowSchema } from './Appointments.db-contract.js'
import { appointmentsTableContract } from './Appointments.table-contract.js'
import { getPostgresPool } from '../../shared/repositories/postgres/pool.js'
import { PostgresRepository } from '../../shared/repositories/postgres/postgres.repository.js'
import { SheetRepository } from '../../shared/repositories/sheet.repository.js'
import type { TableRepository } from '../../shared/repositories/table-repository.js'

type AppointmentsRow = z.infer<typeof appointmentsRowSchema>

let repository: TableRepository<AppointmentsRow> | undefined

export function getAppointmentsRepository(): TableRepository<AppointmentsRow> {
  return repository ??= createAppointmentsRepository(process.env.APPOINTMENTS_STORE)
}

export function appointmentsStore(): string {
  return process.env.APPOINTMENTS_STORE?.trim() || 'sheet'
}

export function createAppointmentsSheet(): SheetRepository<AppointmentsRow> {
  return new SheetRepository({ contract: appointmentsDbContract })
}

export function createAppointmentsRepository(store: string | undefined): TableRepository<AppointmentsRow> {
  const name = store?.trim() || 'sheet'
  if (name === 'supabase') return new PostgresRepository({ contract: appointmentsTableContract, pool: getPostgresPool })
  if (name === 'sheet') return createAppointmentsSheet()
  throw new Error('APPOINTMENTS_STORE must be sheet or supabase')
}
