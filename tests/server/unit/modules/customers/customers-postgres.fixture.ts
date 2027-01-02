import { PGlite } from '@electric-sql/pglite'
import { PostgresRepository } from '../../../../../server/shared/repositories/postgres/postgres.repository.js'
import { customersTableContract } from '../../../../../server/sheets/Customers/Customers.table-contract.js'
import type { customersRowSchema } from '../../../../../server/sheets/Customers/Customers.db-contract.js'
import type { z } from 'zod'
import { now, pglitePool } from '../../shared/repositories/postgres-test-helper.js'

export type Customer = z.infer<typeof customersRowSchema>

export async function customersPostgresFixture() {
  const db = await PGlite.create()
  await db.exec(`
    CREATE SCHEMA app_data;
    CREATE TABLE app_data."Customers" (
      "Timestamp" timestamp(0) without time zone,
      "CustomerID" text PRIMARY KEY,
      "CustomerIndex" text,
      "CustomerName" text,
      "Phone" text,
      "Address" text,
      "Location" text,
      "RegisteredDate" date,
      "Facebook" text,
      "Line" text,
      "Whatsapp" text,
      "Email" text,
      "CustomerType" text,
      "Source" text,
      "ScheduledDays" text,
      "LastVisitDate" date,
      "PreferredContactMethod" text,
      "UpdatedAt" timestamp(0) without time zone,
      "UpdatedBy" text,
      "DeletedAt" timestamp(0) without time zone,
      "PriceGroup" text
    );
  `)
  const { pool, queries } = pglitePool(db)
  return {
    db, pool, queries,
    repository: new PostgresRepository<Customer>({ contract: customersTableContract, pool: () => pool, now }),
  }
}
