---
last_audited: 2026-09-16
audit_sources:
  - server/shared/repositories/sheet.repository.ts
  - server/shared/repositories/sheet-repository.contract.ts
  - server/shared/repositories/utils/gviz-reader.ts
  - server/shared/repositories/utils/gviz-query.builder.ts
  - server/shared/repositories/sheets-api.client.ts
  - server/shared/repositories/google-auth.ts
  - server/shared/contracts/sheet-contract.ts
  - server/shared/contracts/sheet-cell-type.ts
  - server/sheets/Customers/Customers.db-contract.ts
  - server/sheets/Payments/Payments.db-contract.ts
  - server/modules/invoices/invoice.service.ts
  - docs/architecture/backend/operations.md
  - server/modules/invoices/invoice-view-sync-client.ts
---

# Backend Persistence

The persistence layer reads and writes Google Sheets through two separate transports.

`APPOINTMENTS_STORE` and `CUSTOMERS_STORE` select `SheetRepository` (`sheet`, the default) or
`PostgresRepository` (`supabase`) behind `TableRepository`. Postgres connects through the Supabase
transaction pooler with `SUPABASE_DB_URL` and `SUPABASE_DB_CA`. See the
[repository plan](../../plans/supabase-repository.md), [appointment sync](../../features/appointments/sheet-sync.md)
and [customer sync](../../features/customers/sheet-sync.md).

General repositories use unauthenticated GViz for reads and the authenticated Google Sheets API
for writes. The restricted Staff tab uses authenticated SheetsApiClient reads and writes;
its module service resolves columns by live header name and writes with RAW. The login
allowlist reader also uses authenticated Sheets API reads, limited to A:J. The restricted
`Credentials` tab in the same workbook uses authenticated reads and RAW writes for its four
columns `StaffId`, `KeyHash`, `IssuedAt`, and `IssuedBy`.

The Staff allowlist in `server/shared/auth/staff-list.ts` and the customer label lookup in
`server/shared/customers/customer-label-lookup.ts` each share concurrent reads and cache successful
results for 60 seconds. Invalidation prevents an in-flight read from restoring either cache.
The label lookup reads only `CustomerID`, `CustomerName`, and `CustomerIndex` in one unpaginated
Customers query. Ticket lists and garment detail use it for display labels. Missing IDs yield null
labels until the next refresh. A failed lookup logs the error and returns null labels for that
read. The next request retries.

Customer order, photo and invoice projections select source columns by database contract
key order. The customer reader caches sheet results for 60 seconds and shares in-flight
reads. Individual invoice reads bypass this cache so newly issued links can resolve immediately.
Ownership and invoice visibility are checked on projected source rows. Customers
and appointments use Postgres for the customer API. GViz can suppress minority types in
mixed columns and customer projections retain the values that GViz returns.

A `PostgresRepository` may receive a transaction client. Reads and single or batch
writes use that client until the caller commits or rolls back. Customer registration and
booking use transaction-scoped advisory locks. Their work on the lock-owning transaction
uses one pool connection. CustomerIDMapping sheet claims run outside it.

## Structure

Each physical sheet has two files under `server/sheets/<Sheet>/`.

`<Sheet>.db-contract.ts` defines the Zod row schema, `primaryKey`, `sheetName`, spreadsheet ID environment key, and write capability, and satisfies `SheetContract`.

`<Sheet>.repository.ts` exposes a lazily memoized `get<Sheet>Repository()`. Appointments and Customers
also declare Postgres column types in `<Sheet>.table-contract.ts` and return `TableRepository<TDbRow>`.

`SheetRepository<TDbRow>` in `server/shared/repositories/sheet.repository.ts` implements `SheetRepositoryContract<TDbRow>`.

It is the only concrete implementation of `SheetRepositoryContract` and uses database column names only, with no API-shape knowledge or `fieldMap`.

Mapping belongs to the module; see `service-layer.md`.

The append-only `BagItems` ledger shares `ORDERS_SPREADSHEET_ID` with `OrderImages`.
Its six string columns are `id`, `bag_id`, `order_id`, `laundry_item_id`, `created_at`,
and `created_by`, in that physical order. Append audit stamps `created_at`; the caller
supplies the packer's StaffId in `created_by`. Updates and deletes are disabled.

The read-only `Machines` master shares `JOB_TICKETS_SPREADSHEET_ID` with `WashQueue`.
Its nine columns are `id`, `type`, `name`, `capacity_kg`, `status`, `sort_order`, `note`,
`created_at`, and `updated_at`, in that physical order. Append, update and delete are
disabled; there is no audit stamping.

## Reads

`SheetRepository.readRaw` is the single GViz read path and calls `fetchGVizRows` in `server/shared/repositories/utils/gviz-reader.ts`.
`read` builds the query from `ReadQueryDTO` with `GVizQueryBuilder` and calls `readRaw`.
`queryBuilder()` exposes `col`/`lit` bound to the contract so services use field names, never column letters.
Raw results are still mapped by contract columns; aggregate and pivot queries are unsupported.

It reads unauthenticated from `https://docs.google.com/spreadsheets/d/{id}/gviz/tq?...`.

Column letters come from `deriveGVizColumns(contract.row)` in `gviz-query.builder.ts`.

The row schema's key order must match the physical column order of the sheet.

Cell types for equality-filter literals come from the same row schema, via `deriveGVizCellTypes(contract.row)` reading markers set by `sheetDate()`/`sheetDateTime()` in `server/shared/contracts/sheet-cell-type.ts`.
Boolean filter values render as native unquoted `true` and `false` GViz literals.

A native Sheets date or datetime cell only matches a typed literal (`date '...'`/`datetime '...'`); a quoted string silently matches zero rows with no error.

Invoice list and detail reads load the complete `Invoices`, `InvoiceItems`, and `Payments` tabs in parallel. `InvoiceService` assembles the read model and applies filters, sorting, and pagination in memory; `InvoicesView` is not an API read source.

`GET /api/invoice-items` reuses the full `Invoices` and `InvoiceItems` reads and joins them in
memory to return the stored line amounts for live issued invoices without a `Payments` read.

## Writes

`SheetRepository.append`, `batchAppend`, and `update` use `SheetsApiClient` in `server/shared/repositories/sheets-api.client.ts`.

`SheetRepository.updateMany` updates several rows of one sheet. It validates every update before writing, sends all changed cells in one write call, then reads all affected rows in one readback call and returns them in input order. The key-column lookup and write can race if rows move between calls; this TOCTOU risk is accepted. The separate `SheetBatchUpdateContract` exposes this capability; `SheetRepositoryContract` also exposes `readRaw` and `queryBuilder`.

Writes authenticate with a service-account JWT from `google-auth.ts` using `GOOGLE_SERVICE_ACCOUNT_KEY`.

Physical row deletion is enabled only for InvoiceItems and is used when replacing a draft's
items. The repository resolves the tab ID and reads the current rows through the authenticated
Sheets API. It deletes all rows matching the invoice number in one spreadsheet batch update,
processing the highest row index first. Row positions can change between the lookup and the
write. Deleting a draft updates its Invoices header with deletion metadata and retains the
header and item rows.

There is no Apps Script row-write path.

The remaining Apps Script call is `invoice-view-sync-client.ts`, which posts `{ invoiceNumber }` to recompute `InvoicesView` after invoice creation or status updates for external portal compatibility rather than writing a row.

## Schema Locations

API contracts use camelCase frontend-to-backend shapes and live at `contracts/<feature>/<m>-api.schema.ts`.

They satisfy `ModuleApiContract`.

Database contracts use physical column names and live at `server/sheets/<Sheet>/<Sheet>.db-contract.ts`.

Database contracts never live under `contracts/`.

The Google Sheets schema registry is `G:\My Drive\Magicwash\Database\GoogleSheets\*.json`.

It is the read-only source of truth for sheet and column shape; code changes to match it, and the registry is never rewritten to match code.

## Related Documentation

- `service-layer.md` — how services map database rows into API DTOs
- `project-structure.md` — where sheet repository files live in the backend tree
