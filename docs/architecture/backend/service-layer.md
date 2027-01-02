---
last_audited: 2026-09-16
audit_sources:
  - server/shared/services/base-crud.service.ts
  - server/shared/http/crud-routes.ts
  - server/modules/customers/customer.module.ts
  - server/modules/invoices/invoice.module.ts
  - server/modules/invoices/invoice.service.ts
  - docs/architecture/backend/operations.md
  - server/modules/appointments/appointment.service.ts
  - server/modules/customer-packages/package-transaction.service.ts
  - server/modules/price-list/price-list.module.ts
  - server/shared/repositories/sheet-repository.contract.ts
---

# Backend Service Layer

The service layer sits between routes and sheet repositories.

It validates requests, maps database rows to API DTOs, and owns multi-sheet write orchestration.

## Structure

Route (`createCrudRoutes`, or a hand-rolled `ApiHandler`)
→ Service (`BaseCrudService`, or a named class)
→ Sheet Repository (`Pick<SheetRepositoryContract<Row>, ...>`)

Most modules instantiate `BaseCrudService` directly in their `<feature>.module.ts`.

A named service class is used when a module needs something `BaseCrudService` doesn't provide — multi-sheet write orchestration (`InvoiceService`, `PackageTransactionService`) or single-sheet custom write policy (`AppointmentService`).

A third option sits between the two: the module keeps `BaseCrudService` but passes a module-local wrapper typed as `Pick<SheetRepositoryContract<Row>, ...>` that delegates to the sheet repository getter and fills server-owned columns on `append`. `server/modules/items/items.module.ts` uses this to allocate `id` and `item_code` and to apply nullable defaults. Use it when the only extra behavior is server-owned identity or defaults on write.

Services and wrappers declare only the repository methods they call, including inherited service paths; intersect with `SheetBatchUpdateContract<Row>` when calling `updateMany`. `SheetRepository` implements the full `SheetRepositoryContract` and `SheetBatchUpdateContract`.

## Responsibilities

Routes in `server/shared/http/crud-routes.ts` handle HTTP transport only.

`GET` collection calls `service.list`, `POST` calls `service.create`, `GET` item calls `service.getById`, and `PATCH` calls `service.update`.

Invoice routes are hand-rolled in `server/modules/invoices/invoice.module.ts` because `create` returns a six-outcome union and the invoice list returns the shared paginated envelope with a real total.

`BaseCrudService` in `server/shared/services/base-crud.service.ts` validates requests against the module's `ModuleApiContract`.

It applies `fieldMap` and `jsonColumns` to map database rows to API DTOs and projects responses to `api.response.*.shape`.

Named services orchestrate writes that span more than one sheet.

`InvoiceService` in `server/modules/invoices/invoice.service.ts` reads `Invoices`, `InvoiceItems`, and `Payments` in parallel and assembles invoice DTOs in memory. It writes `Invoices`, `InvoiceItems`, and `OrderForm`, then triggers an `InvoicesView` resync for external portal compatibility.

Sheet repositories use database column names only and have no public API-shape knowledge.

See `persistence.md` for the repository and contract layer.

## Invoice provenance and order filtering

Invoice create accepts optional line fields `sourceItemId` and `sku`. Order-seeded lines carry their
order item ID. PriceList selections carry the selected row's item code, which is cleared by manual
description edits. The create service reads the source order's items once when any line supplies
`sourceItemId`. It verifies ownership before writes and returns HTTP 422 with a `validation_error`
for a foreign item or a source item on an invoice with no order.

The fields persist as `InvoiceItems.source_item_id` and `InvoiceItems.sku`. Invoice detail returns
both as nullable fields. `GET /api/invoices?orderId=<id>` matches an invoice if any of its lines
has that `source_order_id`. The service filters the full-load reads before pagination and retains
every line when calculating the matching invoices' totals.

`GET /api/invoice-items` skips deleted headers, treats invoice status as `ISSUED` after trimming
and uppercasing, and requires a matching header, invoice number, and line ID. It applies
`orderId` to the line's source order. Lines on `CYCLE` invoices return a null source order
and never match this filter. Results sort by issue date descending, invoice number descending,
then line number ascending before pagination.

## Invoice drafts

Draft writes share invoice creation's request validation, source item checks, row mapping,
and totals. Creation generates an invoice number from the Bangkok year and month plus eight
random digits and checks for collisions with an authenticated read. Creation and editing
reject an order covered by another live draft or issued invoice. Editing replaces the item
rows and updates the same header. Deleting stamps the header with the Bangkok deletion timestamp
and the acting staff ID, keeping its item rows. Staff list and detail omit deleted headers. A
deleted draft returns 404 on draft writes and releases its order for billing. Its invoice number
remains reserved.

Approval sets the status to issued and uses the current Bangkok date, then links the source
order when present and refreshes InvoicesView. It checks for another live issued invoice
covering the order. Repeating approval on an issued invoice retries the order link and view
refresh while preserving its issue date. The response reports which steps succeeded.
Customer app reads and public invoice links omit drafts and their lines. The customer read service
owns the legacy OrdersView and InvoicesView projections, including balances based on verified
payments. See [LINE customer login](../../features/customers/customer-login.md).

## Placement Rule

Declare `fieldMap` and `jsonColumns` on the module or the named service that owns it (e.g. `customer.module.ts`, or `invoice.service.ts` for invoices), never on the repository.

A repository must remain reusable across any DTO shape.

Place write orchestration across multiple sheets in a named service, never in a route handler or repository.

## Related Documentation

- `persistence.md` — sheet repository and contract layer this depends on
- `module-structure.md` — where service and module files live inside a feature folder
