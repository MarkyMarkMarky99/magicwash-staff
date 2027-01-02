# Supabase repository — plan

Status: step 1 (repository class and tests) approved and built 2027-01-02. Nothing uses it yet, and nothing else
is approved. Reads and writes stay behind the Vercel API; see `single-api-gateway.md`.

## Goal

Move tables from Google Sheets to Supabase Postgres one at a time, without changing API contracts or
the frontend. Appointments is the first table. Writes stay behind the backend and its permission table.

The owner no longer reads the sheets by hand, so a migrated table does not need to be copied back.

## Round one changes storage only

Owner's direction, 2027-01-02: copy the table as it is and change only the repository layer. Same columns,
names, values and API responses; no cleanup, renames or new behavior. Improvements come in a later round.

## Verified facts (live Appointments sheet, 2027-01-02, read only)

- 1,133 rows; no blank and no duplicate `AppointmentID`.
- `AppointmentDate` is a real date in every row.
- 50 `CreatedAt` cells are text such as `99/99/9999 99:99:99`; the
  existing `scripts/one-off/fix-text-datetimes.ts` reads them day-first.
- 7 cells hold `''` where others are blank (`ServiceTier` 1, `Vehicle` 6).
- GViz sorts nulls first ascending and last descending. Postgres does the opposite by default.
- GViz `contains` and `=` are case-sensitive.
- GViz returns dates as `Date(2026,3,1)`. Append returns the prepared input; update returns formatted cell text.

## Interfaces

Split the storage-neutral part out of `SheetRepositoryContract`. `readRaw`, `queryBuilder` and
`readFresh` stay on `SheetRepository` only.

```ts
type Key<T> = Extract<keyof T, string>
type Patch<T> = { [K in keyof T]?: T[K] | '' | null }

interface RowUpdate<T> { keyValue: string; patch: Patch<T> }

interface TableRepository<T extends object> {
  read(query?: ReadQueryDTO<Partial<T>>): Promise<Partial<T>[]>
  /** Returns every matching row, duplicates included; [] for no keys. */
  readByKeys(keys: readonly string[], select?: readonly Key<T>[]): Promise<Partial<T>[]>
  append(row: Partial<T>): Promise<T>
  batchAppend(rows: readonly Partial<T>[]): Promise<T[]>
  update(keyValue: string, patch: Patch<T>): Promise<T>
  updateMany(updates: readonly RowUpdate<T>[]): Promise<T[]>
  delete(keyValue: string, deletedBy: string): Promise<T>
}

type ColumnType = 'text' | 'number' | 'boolean' | 'date' | 'timestamp'

interface TableContract<T extends object> {
  schema: string
  table: string
  primaryKey: Key<T>
  columns: Record<Key<T>, ColumnType>
  audit?: { onAppend?: readonly Key<T>[]; onUpdate?: readonly Key<T>[] }
  writes: { append: boolean; update: boolean; delete: boolean }
}

class PostgresRepository<T extends object> implements TableRepository<T> {
  constructor(input: { contract: TableContract<T>; pool: () => Pool; now?: () => Date })
}
```

- `TableContract` is independent of the sheet contract: no sheet name, spreadsheet id or cell-input rules.
  It states each column's type, because the sheet row schema types some timestamps as plain strings.
- Column names stay the same, so field maps and transformers do not change.
- `SheetRepository` and `PostgresRepository` share the interface, not a base class.
- One service edit is unavoidable at cutover: `AppointmentService.reorder` and its write-error wrapper use
  `queryBuilder`/`readRaw`; they move to `readByKeys`, which both repositories implement.

### Files

```
server/shared/repositories/
  table-repository.ts       interface and table contract
  write-errors.ts           write error classes, moved out of the Google client
  sheet.repository.ts       gains readByKeys
  postgres/
    postgres.repository.ts  check, build SQL, run, map the result
    sql-builder.ts          builds SQL and parameters; never connects
    sheet-compat.ts         returns values in today's sheet shape; deleted in a later round
    pool.ts                 connection settings
```

### Left out until a table needs it

- `preserveNullValues`: one sheet sets it, not Appointments.
- One transaction across several repositories. Design it before moving invoices.
- Range and other non-equality filters, used by Active Orders and job tickets.
- Deleting several rows by condition.

## Behavior PostgresRepository must keep

| Case | Rule |
|---|---|
| Property absent from an update | Column untouched |
| Primary key inside an update patch | Dropped; the key never changes |
| `''`, `null` or `undefined` in an update | Column cleared (stored as NULL) |
| Blank or absent column on append | Stored as NULL; the append response still shows `''` as today |
| Stored blank | `null` from reads; update results keep today's shape |
| Filter value `null`, `undefined`, `''` | Filter ignored |
| Apostrophe in a filter or keyword | Stripped before comparing, as today |
| Keyword search | Case-sensitive literal substring, not `ILIKE`; `%` and `_` are not wildcards |
| Sort | `NULLS FIRST` ascending, `NULLS LAST` descending, then primary key as a stable tie-break |
| Unknown column name | Throws; identifiers come only from the contract |
| Update of a missing key | `WriteRejectedError` |
| `updateMany` | One transaction; all rows or none; results in input order |
| Audit columns of the operation (overrides the rows above) | Absent or `undefined` stamps Bangkok time; `null`, `''` and any non-standard format are rejected |
| Dirty values | Reads are not validated with the Zod row schema |

**Dates.** `date` for date-only columns; `timestamp(0) without time zone` for Bangkok timestamps. In round
one each operation returns the same text shape it returns today (`Date(2026,3,1)` from reads, formatted
text from updates), so no consumer changes. Moving to [the datetime convention](../conventions/datetime.md)
is a later round.

**Write errors.** Reuse the existing classes, because services test them with `instanceof`. A constraint
error or confirmed rollback is `rejected`. A connection lost around commit is `unknown` and never retried
automatically.

## Connection

- Driver `pg`, used only in the backend. `updateMany` needs one transaction with a different patch per
  row; `supabase-js` would need a database function for that.
- Supabase transaction pooler; parameterized unnamed queries; no session state.
- One lazy pool per warm instance, starting at `max: 2`. Connect timeout 3 s, idle 10 s, statement 5 s,
  lock 2 s. Check these against current provider limits when building.
- TLS verified with the Supabase CA. Never disable verification.
- A dedicated database role limited to schema `app_data`. The owner puts its connection string in Vercel.

## Table

Use the table that exists: `sheets_current."Appointments"`, which the hourly MagicwashAI mirror keeps in step
with the sheet. At cutover it moves to a schema the mirror does not touch:

```sql
CREATE SCHEMA app_data;
REVOKE ALL ON SCHEMA app_data FROM PUBLIC, anon, authenticated;
ALTER TABLE sheets_current."Appointments" SET SCHEMA app_data;
```

What the mirror does to a direct write (from its code, not tried live): a row that is only in Supabase stays
but gets `_removed_at`; an edit to a row that is also in the sheet is overwritten with the sheet's value. So
the app must not write to this table while the mirror still covers it.

Before the first write after the move:

- Settle every row with `_removed_at` set. The repository does not know that column and would show them.
- Drop `_source_row`, `_sheet_cells` and `_removed_at`, or confirm they accept an insert that omits them.
- `RouteOrder` is `numeric`, which the driver returns as text; the repository casts number columns.
- Keep the primary key as the only unique constraint: every duplicate on append is reported as that key.
- Repoint the two MagicwashAI readers, `work/customer-care/profile-reader.mjs` and `history.sql`.

## Contract tests

One suite runs against both repositories: the sheet one with its existing fakes, the Postgres one on an
in-process Postgres. It covers every row of the behavior table, plus Thai text, apostrophes, backslashes,
JSON text, numeric-looking strings, Bangkok midnight, empty and duplicate batches, a batch that fails
halfway, and failures before, during and around commit. The pooler and TLS need a separate live check.

## Writers and readers outside the repository layer

Changing the repository does not reach these. Each must move before cutover.

- **LINE booking (`CreatedBy` = `liff`)** appends to the sheet through Apps Script `MagicwashAppointment`:
  at least 47 rows from October to December 2026, the latest on 29 December. It must post to the webapp
  API and keep its duplicate-booking check and new-appointment notice. This can ship while the sheet is
  still the primary, so do it first.
- **`CreatedBy` = `claude-code`**: at least 3 rows in December 2026, probably `appointment_manager.py`
  through the same Apps Script. Same fix, or retire it.
- **Customer portal** reads the sheet directly in `server/modules/portal/portal-source-reader.ts`.

## Moving Appointments

1. Build the interface split, `PostgresRepository` and the contract tests. No production change.
2. Write a read-only compare of the existing mirrored table against the sheet. It reads the sheet with the
   authenticated API, not GViz, which hides cells whose type differs from the rest of the column. It lists
   text dates, possible day/month swaps, and missing or extra keys. Unresolved rows block cutover.
3. Shadow period: the sheet stays the primary and the existing hourly mirror keeps Supabase in step. Compare daily.
4. Cut over after closing time: block every appointment writer, let running requests finish, stop the
   mirror and wait for any running one, then do the final mirror and compare, and move the table to `app_data`. Switch staff reads, **customer portal reads**
   (`server/modules/portal/portal-source-reader.ts` reads the sheet itself and caches it for 60 s) and
   writes together. Clear the portal cache and confirm all traffic uses
   Supabase before reopening writes. Switching staff reads first would show stale rows right after a save.
5. Rollback needs its own script, tested before cutover: block writes, let running requests finish, snapshot Postgres, restore the sheet
   by key with IDs, audit times, blanks, text and date cell types intact, verify with an authenticated
   readback and matching GViz/API results, then switch every
   reader and writer. Postgres stays the primary if verification fails.
6. Before cutover: remove Appointments from the MagicwashAI mirror and set up a backup for `app_data`.

## Progress, 2027-01-02

- Customers supports `CUSTOMERS_STORE` and [sheet sync](../features/customers/sheet-sync.md). CustomerIDMapping stays in Sheets.
- The table is in `app_data` and the hourly mirror skips it. The unused helper columns stay, nullable.
- Instead of the one-off rollback script of step 5, a scheduled sync copies Supabase back to the sheet and
  imports LINE bookings: `docs/features/appointments/sheet-sync.md`. Rollback is a last sync, then
  `APPOINTMENTS_STORE=sheet`.
- Functions run in Tokyo (`hnd1`), beside the database.
- Measured inside Vercel functions, typical milliseconds:

| Read | Sheet, US | Supabase, US | Sheet, Tokyo | Supabase, Tokyo |
|---|---|---|---|---|
| One day | 335 | 148 | 250 | 8 |
| One appointment | 310 | 148 | 260 | 7 |
| All 1,147 | 456 | 617 | 405 | 66 |

  Supabase writes from Tokyo: create 9 to 59, update 16, reorder 41; from the US: 149 to 184, 297, 743.
