import { PGlite } from '@electric-sql/pglite'
import type { Pool } from 'pg'
import { PostgresRepository } from '../../../../../server/shared/repositories/postgres/postgres.repository.js'
import type { SqlQuery } from '../../../../../server/shared/repositories/postgres/sql-builder.js'
import { appointmentsTableContract } from '../../../../../server/sheets/Appointments/Appointments.table-contract.js'
import type { appointmentsRowSchema } from '../../../../../server/sheets/Appointments/Appointments.db-contract.js'
import type { z } from 'zod'

export type Appointment = z.infer<typeof appointmentsRowSchema>

export const now = () => new Date('2026-03-31T17:00:00Z')

export const contract = appointmentsTableContract

export async function postgresFixture() {
  const db = await PGlite.create()
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE SCHEMA app_data;
    REVOKE ALL ON SCHEMA app_data FROM PUBLIC, anon, authenticated;
    CREATE TABLE app_data."Appointments" (
      "AppointmentID" text PRIMARY KEY,
      "CustomerID" text,
      "AppointmentType" text,
      "AppointmentDate" date,
      "TimeSlot" text,
      "Status" text,
      "Address" text,
      "PickupOrderID" text,
      "DeliveryOrderID" text,
      "Notes" text,
      "CreatedAt" timestamp(0) without time zone,
      "UpdatedAt" timestamp(0) without time zone,
      "CreatedBy" text,
      "UpdatedBy" text,
      "ServiceTier" text,
      "DeletedAt" timestamp(0) without time zone,
      "DeletedBy" text,
      "Vehicle" text,
      "RouteOrder" numeric
    );
    REVOKE ALL ON app_data."Appointments" FROM PUBLIC, anon, authenticated;
  `)
  const { pool, queries, releases } = pglitePool(db)
  return { db, pool, queries, releases, repository: new PostgresRepository<Appointment>({ contract, pool: () => pool, now }) }
}

export function pglitePool(db: PGlite) {
  const queries: SqlQuery[] = []
  const releases: boolean[] = []
  const query = async (input: SqlQuery) => {
    queries.push(input)
    const result = await db.query(input.text, input.values)
    return {
      rows: result.rows,
      command: input.text.split(' ')[0],
      rowCount: result.affectedRows ?? result.rows.length,
    }
  }
  const pool = {
    query,
    connect: async () => ({ query, release: (discard: boolean) => releases.push(discard) }),
  } as unknown as Pool
  return { pool, queries, releases }
}
