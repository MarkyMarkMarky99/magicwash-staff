---
last_audited: 2026-09-07
audit_sources:
  - api/[...path].ts
  - server/api/route-registry.ts
  - server/shared/http
  - server/shared/repositories
  - contracts/shared/api.schema.ts
---

# Backend Operations and API Conventions

## Runtime and imports

Vercel treats every JavaScript or TypeScript file under `api/` as a serverless function. Keep the
single gateway at `api/[...path].ts`; gateway, registry, modules, and helpers live outside `api/`.

Backend code has no path aliases. Every relative import or export specifier, including dynamic
imports in `server/api/route-registry.ts`, uses an explicit `.js` extension. Type checking and
`vercel dev` do not reliably detect a missing extension under the native ESM production runtime;
run a real Vercel build or deployment before accepting a change that affects backend module imports.

## Contracts and validation

- Feature API schemas and enums live in `contracts/<feature>/`; they satisfy
  `ModuleApiContract`. Shared response envelope schemas, error codes, and pagination metadata live
  in `contracts/shared/api.schema.ts`.
- API contracts are camelCase and never import database shapes. Database schemas, repository types,
  services, and handlers never live in `contracts/`.
- Validate every public service boundary with `parseOrThrow`; invalid input returns HTTP 422. Use
  Zod coercion, defaults, and refinements in the public schema rather than casts or duplicated
  private validation. Derive types with `z.input`/`z.infer`.
- Build success and error envelopes only through `ok`, `created`, `okPaged`, and `ApiError`; do not
  create parallel envelope types.

## Modules, mapping, and reads

Routes use `createCrudRoutes(service, api)` unless the flow is genuinely nonstandard. Modules own
`fieldMap` and `jsonColumns`; repositories know only physical database column names and never
import contracts or modules. Complex joins, multi-sheet workflows, and nonstandard outcomes use a
dedicated module service.

`BaseCrudService` validates the list query, reserves keyword/page/perPage/sort fields, maps other
query fields to `where`, maps API fields to database fields, and projects responses through the API
response schema. Keep custom query paths only for different semantics and test them.

The Items master uses the `Items` tab in `PRICE_LIST_SPREADSHEET_ID` and exposes `GET /api/items`,
`GET /api/items/:id`, `POST /api/items`, and `PATCH /api/items/:id`. Its API contains item identity,
classification, display names, active state, and image URL; pricing and service fields remain in
PriceList. Collection reads include inactive items unless `active=true` or `active=false` is supplied.
Creates assign an eight-character lowercase alphanumeric `id`, the next `ITM-####` code after the
largest numeric suffix currently readable in Items, nullable fields as null, and `active=true` by
default. Client-provided `id` and `itemCode` are rejected. The read-then-append code allocation
has a cross-instance race because Sheets provides no atomic sequence operation; callers must not
assume concurrent creates receive distinct codes. `POST /api/price-list` is deliberately disabled
with 405 and `Allow: GET`; PriceList GET and PATCH remain available. This stops new PriceList rows
from allocating item codes independently of Items while preserving its physical sheet structure.
Items serializes nullable write fields as empty cells so PATCH with null clears an existing value;
its response transformer returns those blank optional fields as null.

Legacy dirty cells must not become 500 responses. JSON view columns listed in `jsonColumns` decode
to their API fields with `[]` for malformed arrays and `null` for malformed objects; correct a
wrong materialized view in its Apps Script source rather than guessing in the API or frontend.

The staff-authenticated `bag-items` module exposes collection GET and POST only.
GET requires at least one of `bagId` or `orderId` and applies supplied filters with equality.
POST records a garment in a bag, generating its short id and stamping the append timestamp.
An existing `bag_id` / `laundry_item_id` pair returns its original row without another append.
This read-before-append check is not atomic across concurrent requests because Sheets has
no unique-pair constraint. See `docs/features/orders/contracts/bag-item.md` for the contract.

The staff-authenticated `packaging-bags` module exposes `POST /api/packaging-bags/confirm`.
It validates all bag assignments and each `weightKg` (the WEIGHT order-image rule) before writing, then appends missing WEIGHT OrderImages (photo URL in `image_path`, kg in `quantity`) and
BagItems, provisions LOG-BAG tickets and the weight-photo ticket and score of each bag, and completes Packaging ITEM tickets through the shared
transition core. Only after every write succeeds does it attempt bag-tag printing. A failure
retains partial writes for an explicit staff retry; it does not roll back. See
[Packaging Confirm](../../features/packaging/confirm.md) for its request and response contracts.

The staff-authenticated `machines` module exposes only `GET /api/machines`, returning
washers and dryers of every status without pagination, ordered by type (WSH before DRY),
sortOrder ascending (null last), then id. WashQueue POST requires `machineId`, checks
that the Machines row is ACTIVE before any write, and stores `machine_id`. Unknown or
unavailable machines return 422. Each machine has its own FIFO queue in the frontend;
the backend retains the shared workflow without enforcing FIFO. See
[WashQueue](../../features/wash-queue/wash-queue.md).

The staff-authenticated `laundry-items` module exposes collection GET/POST and item GET/PATCH
at `/api/laundry-items`. It stores customer-owned physical garments in the separate
`LAUNDRY_ITEMS_SPREADSHEET_ID` workbook, tab `LaundryItems`. API fields use camelCase.
The client supplies an eight-character base62 tag id; any existing id, including a deleted
row's id, returns 409 without an append. This read-before-append check is not atomic across
concurrent requests because Sheets has no unique-key constraint. Collection reads accept
optional `customerId` equality and `keyword`, and exclude nonempty `deleted_at` before paging.
Create requires `id`, `customerId`, and `createdBy`; optional fields are `itemId`, `washProgram`,
`notes`, and `imageUrl`. The nullable cover photo URL is stored in physical column L,
`image_url`, after `deleted_by`. PATCH requires `updatedBy` and at least one of those optional
fields; null clears an optional field, including the cover photo URL. Identity, customer, creation and deletion fields are not patchable.
The gateway also accepts `PATCH /api/laundry-items/:id` (exactly two path segments) with
`x-service-key` exactly matching server-only `AI_SERVICE_KEY` via `crypto.timingSafeEqual` on equal-length buffers; an unset or blank key disables this exception, and a wrong key falls through to normal staff authentication.
On this laundry route the key permits only `itemId` and optional `updatedBy` (other fields return 403).
The same key also permits collection/item appointments GET, collection POST, item PATCH, and
collection/item customers GET; job-ticket collection/department-work GET; work-order collection GET; work-transaction collection GET;
staff directory GET (exactly `GET /api/staff/directory`);
work-order item PATCH, with either `status` set to COMPLETED or `dueDate` alone (other bodies return 403);
and job-ticket complete-order, complete-orders, and reopen POST. Job-ticket AI writes are limited to Washing and Ironing.
These service-key routes resolve their actor via `findStaffById('AI')`
from the active Staff allowlist; a missing or inactive AI row returns 403. Actor fields are replaced
with that row's StaffId. The read-only secretary status route uses the same key without a Staff actor.
Other methods and routes retain their normal authentication.
The shared CRUD handler supplies authenticated staff actors. Repository audit declarations
stamp `created_at` on append and `updated_at` on update using Bangkok `yyyy-MM-dd HH:mm:ss`.
Item GET/PATCH validate the same tag format and return 404 for missing rows. There is no delete
endpoint. Job-ticket orchestration remains outside this module.

Appointments retain generic CRUD behind an appointment-specific request boundary. For the literal
StaffId AI and for secretary requests, create accepts Bangkok today through today+13 inclusive, excludes Tuesdays, and
requires today's slot start to be strictly later than the current Bangkok minute. PATCH changing
the stored date accepts tomorrow through today+14 inclusive, excluding Tuesdays (shop closed). Unchanged dates
(compared after sheet-date normalization), cancellations (`status: CANCELLED`), and PATCHes without
a date have no date policy. Other staff retain existing behavior. Date policy failures return 422 with a readable message and applicable date bounds before
any write. See [Delivery order links](../../features/appointments/delivery-orders.md) for the link
contract. AI and secretary link edits return 400 for an appointment already marked
COMPLETED, CANCELLED, or NO_SHOW. These checks use a separate appointment read.

`POST /api/laundry-items/register` accepts `{ customerId, garments: [{ tag, imageUrl, itemId }] }`
with at least one unique tag and a nullable itemId. The session supplies `createdBy` and the
acting staff id. It returns 201 with `{ registered: string[], alreadyRegistered: string[],
failed: string[], aiTriggered: boolean }`. Invalid payloads (including duplicate tags) return 422;
an unknown customer returns 404. A tag belonging to another customer returns 409 `TAG_CONFLICT`,
with the tags in the message and `error.details.tags`, before any write. Soft-deleted garments
count as absent. GET/PATCH `/register` and POST to any other item id return 404.

The registration service reads LaundryItems once, appends new garments in a batch, then reads
LaundryItemPhotos once and appends REGISTRATION rows for new garments and existing same-customer
garments missing a live registration photo. Writes are sequential and not atomic; the existing
CRUD wrapper is unchanged. A garment-write failure propagates. A photo read/write failure returns
affected tags in `failed`; a retry skips garment creation and repairs missing photo rows.
Read-before-append checks have no cross-instance uniqueness guarantee.

When a newly created garment has null itemId, the service awaits a best-effort
`POST {VITE_AI_GATEWAY_URL}/tasks/classify-laundry-items`, with server-only
`Authorization: Bearer <AI_GATEWAY_SECRET>`, session `x-acting-staff-id`, body `{ "input": {} }`,
and a 15-second timeout. Any 2xx sets `aiTriggered` true. Missing configuration or trigger failure
returns false and never fails registration. No secret is logged.

The staff-authenticated `order-garments` module exposes collection GET/POST and item GET/PATCH
at `/api/order-garments`, bound to tab `OrderGarments` in `LAUNDRY_ITEMS_SPREADSHEET_ID`.
API fields use camelCase. The server generates the row id using the order-items short-id generator;
client-supplied ids are rejected. Create requires `orderId`, `laundryItemId`, `status`, and
`createdBy`; optional nullable fields are `orderitemId` and `notes`. PATCH requires `updatedBy`
and at least one of `orderitemId`, `notes`, or `status`; null clears `orderitemId` and `notes`.
`laundryItemId` uses the eight-character base62 tag schema. Status values are `RECEIVED`,
`WASHING`, `DRY_CLEANING`, `IRONING`, `PACKING`, `READY`, and `DELIVERED`.
Collection reads accept optional `orderId` and `laundryItemId` equality filters, pagination,
and sorting by `id`, `createdAt`, or `updatedAt`, without keyword search. They exclude nonempty
`deleted_at` before paging. The shared CRUD handler replaces `createdBy` and `updatedBy` with
the session staff actor. Repository audit declarations stamp `created_at` on append and
`updated_at` on update using Bangkok `yyyy-MM-dd HH:mm:ss`. Identity, order, garment, creation,
and deletion fields are not patchable. Missing item GET/PATCH returns 404. There is no delete endpoint.

The staff-authenticated `laundry-item-photos` module exposes collection GET/POST and item GET/PATCH
at `/api/laundry-item-photos`, bound to tab `LaundryItemPhotos` in `LAUNDRY_ITEMS_SPREADSHEET_ID`.
API fields use camelCase. The server generates the row id using the order-items short-id generator;
client-supplied ids are rejected. Create requires `laundryItemId`, `photoType`, `imageUrl`, and
`createdBy`; optional nullable fields are `orderId` and `notes`. PATCH requires `updatedBy`
and at least one of `orderId`, `photoType`, or `notes`; null clears `orderId` and `notes`.
`laundryItemId` uses the eight-character base62 tag schema. Photo types are `REGISTRATION`,
`BEFORE`, `AFTER`, and `DEFECT`. Collection reads accept optional `laundryItemId`, `orderId`, and `photoType`
equality filters, pagination, and sorting by `id`, `createdAt`, or `updatedAt`, without keyword
search. They exclude nonempty `deleted_at` before paging. The shared CRUD handler replaces
`createdBy` and `updatedBy` with the session staff actor. Repository audit declarations stamp
`created_at` on append and `updated_at` on update using Bangkok `yyyy-MM-dd HH:mm:ss`.
Identity, garment, image URL, creation, and deletion fields are not patchable.
Missing item GET/PATCH returns 404. There is no delete endpoint.
Create rejects `photoType` `REGISTRATION` with 400, because registration photos are written only by
the garment register route. When `orderId` is present and nonempty, create reads `OrderGarments` for that
`laundryItemId` and `orderId` and rejects with 400 "Garment is not in this order" unless a row with an
empty `deleted_at` exists. Without `orderId` there is no order read.
The garment detail page saves one photo per create call. Cost per call: 0 or 1 `OrderGarments` read
(only with `orderId`) and 1 Sheets API write.

## Public delivery tracking

`GET /api/delivery-tracking/:orderImageId` serves the customer page opened from a bag-tag QR,
without login at `/b/:orderImageId`. It returns 404 unless the id is a `WEIGHT` or `PACK`
OrderImages row, or a legacy Packaging `BAG` row that has its `LOG-<orderId>-<id>-LOG-BAG` ticket.
The response lists every WEIGHT and PACK image of the same order, plus such legacy BAG bags,
ordered by image creation time. Only WEIGHT rows return kg; PACK and legacy BAG return null for
both the current photo and sibling bags. The customer page omits null weight figures, units and
weight in accessible labels. The response includes the order's received
date and status label and its customer index; it never returns customer name, phone, or address.
Only `https://` image paths are returned; legacy relative paths become `null`. Delivery state
comes from the scanned bag's JobTickets id `LOG-<orderId>-<orderImageId>-LOG-BAG`: Completed
means Delivered with `deliveredAt` normalized from `completed_at` (null when empty); In Progress
means Out for delivery with no delivered time. Other states use the OrderForm status label.
Proof of delivery is the https image path of the newest same-order DELIVERY OrderImages row,
or null. Packaging Confirm writes WEIGHT or PACK rows; BAG rows without a bag ticket are never bags. This endpoint does not read Appointments.

## Live portal reads

`server/modules/portal/` exposes read-only `GET /api/portal/orders` and
`GET /api/portal/invoices`, plus `GET /api/portal/customers/:customerId`, in the normal
success envelope, without pagination. The customer route returns `{ customer, orders,
invoices, appointments, packages }` or 404 for a missing customer. Customer and appointment
projections preserve React GViz scalar/date formats; appointments include every matching
row. The portal returns a scalar delivery order ID for a single link and null for zero or multiple links.
Packages port CustomerPackageViewBuild.js, including transaction JSON, running credits,
and status computed at request time. The gateway supports an explicitly registered nested
item path for this route. Other three-segment portal paths return 404.

The module reads each whole source sheet once through unauthenticated GViz, selecting only
required columns derived from database contract key order. All needed sheets load in parallel.
A module-local singleton caches each sheet for 60 seconds after completion and shares one
in-flight read across callers. Failures are not cached; the cache clock is injectable in tests.
Customer and identity filters apply before assembly, with related items/payments restricted
to those parents. It assembles the Apps Script OrdersView / InvoiceViewSync projections;
it never reads or writes a materialized view.
Orders accept optional `customerId` and `orderId`; invoices accept `customerId` and
`invoiceNumber`. Filters use exact string equality and preserve source invoice/order row order.

The contracts in `contracts/portal/` preserve React GViz field order, scalar values,
and JSON text, including blank source cells as empty strings inside nested JSON.
Orders copy physical OrderForm column S (`invoice_id`) to `invoiceNumber` and
`received_date` to `createdAt`. `syncedAt` is the request assembly date in Asia/Bangkok,
matching the live view's date-cell precision rather than its historical sync time;
the envelope `meta.timestamp` provides a full response timestamp.
GViz date/datetime cells become native Date objects for their Bangkok wall-clock time;
numbers stay numbers and null source cells become empty strings for assembly. GViz can
coerce mixed-column values to strings or suppress minority types entirely. The integration
source parity check accepts the captured old-reader JSON baseline and reports every selected
column's differences and nonblank-to-empty losses, excluding rows blank across all selected
columns for alignment. Such losses are not repaired. Normal repository reads remain live.
Top-level text columns stringify numeric identifiers as the live view's GViz
response does; nested JSON retains numeric values that GViz returns.
React's declared date columns become YYYY-MM-DD; native billing-period dates retain
GViz `Date(...)` values because React does not convert those columns. Native dates
inside JSON become UTC ISO strings, as Apps Script JSON.stringify serializes Date objects.

Invoice calculations deliberately belong to this module rather than the existing
InvoiceService: source `net_total` drives subtotal, invoice adjustments round at each
step, item adjustments keep an unrounded per-unit running amount, and only VERIFIED
payments affect paidAmount. All non-deleted payments remain visible. DRAFT and other
non-ISSUED statuses pass through, and cancellation does not zero the computed balance,
matching InvoiceViewSync.js. Deleted invoices are omitted. Historical materialized-view
row order, stale rows, and stale calculated values are not reconstructible from live sources.

## Department scan and Start

Only garment-department advance and Start opt into route sync. They plan against live JobTickets
from one authenticated `readFresh` snapshot filtered to the requested orders, with normalized order
IDs, garment tags and timestamps. One plan per garment can complete earlier steps without EARN and
reset later In Progress steps. A planned reset triggers one more snapshot. The service rebuilds
each plan and drops changed garments before submitting one `updateMany`. Plans without resets
write after one JobTickets read. A concurrent write that lands after the last check can still be
overwritten.

BagItems is read once at final validation when a plan resets Packaging or moves a non-Packaging
step. An existing assignment blocks the plan unless the Packaging target only moves steps forward.
Packaging Confirm and Logistics advance keep their legacy transition policy. Complete-order and
complete-orders continue bypassing gating and scoring. See the
[job-ticket contract](../../features/orders/contracts/job-ticket.md) for outcomes and audit fields.

## Sheets writes and certainty

Schema key order is physical column order for GViz reads; never reorder it cosmetically. Append
rows are full header width. Unspecified values normally serialize as `''`; repositories that preserve
nullable values send `null`, which the Values API skips. An append response can therefore report an
`updatedRange` that omits trailing blank cells. The landed-range check requires column A anchoring,
coverage of every submitted nonblank value, and no columns beyond the submitted width. Echo
normalization restores the full known width. General repository writes use Google Sheets API with `USER_ENTERED`;
`valueInput` declarations guard unsupported column intent and do not change the wire option. APPEND
writes complete rows and UPDATE patches changed columns, then verifies row identity.

A write response echoes the row as it was serialized for the wire, not as a read would return it.
Unspecified columns come back as `''` where a GViz read of the same row yields `null`, so a create
or update response can carry `''` for a field its API schema types as `boolean | null`. Write
responses are not runtime-validated, so this passes through to the caller. Measured on
`POST /api/laundry-photos` (2026-09-07): `checked` and `isActive` returned `''`, and the same row
read back through `GET` returned `null`. Treat a write response as write confirmation plus the
server-owned fields (id, audit timestamps); re-read when the caller needs read-shaped values.

Write outcomes distinguish rejected from unknown persistence. Never auto-retry a write after a
request was sent: a transport failure can follow a committed write and retry can duplicate data.
Token acquisition may be retried. Unsupported delete must fail rather than report false success.

`classifySheetWriteFailure` in `server/shared/repositories/write-failure.ts` is the single place that
maps a thrown write error to that certainty, and every module reads it from there. `WriteRejectedError`
and `DuplicateRowKeyError` are `rejected`, because nothing was stored. `WriteTransportError`,
`WriteCommittedUnreadableError` and `WriteRowIdentityMismatchError` are `unknown`, because the row may
have landed. An unrecognised error is `unknown`, never `rejected`: claiming `rejected` invites a retry
that duplicates data, so a new error class must be added to the classifier deliberately.

All sheet row writes use the Google Sheets API; there is no SheetLib or Apps Script row-write
fallback. `APPSCRIPT_INVOICE_VIEW_SYNC_URL` only recomputes `InvoicesView`. Browser photo upload
sends its image binary to Firebase Storage and then writes the row through this API like any other
module; the binary itself never passes through the backend.

Invoice printing uses the collection endpoint `POST /api/invoice-prints`. The backend forwards only
the invoice number to the shop print service. `PRINT_SERVER_URL`, `CF_ACCESS_CLIENT_ID`, and
`CF_ACCESS_CLIENT_SECRET` are server-only environment variables; Cloudflare Access credentials must
never be exposed to browser code or API responses.

Garment print requests use `MWG-<tagId>` in `tags[].tagId`, validated by the printed-code schema;
the sheet ID schema stays eight alphanumeric characters. IDs are generated and deduplicated before
adding the print prefix. The printer encodes the supplied field unchanged. Bag print requests use
`MWB-<orderImageId>` in `barcodeValue`; their QR remains the customer tracking link.

`BAG_TAG_PRINT_ENABLED` enables one bag tag after each saved WEIGHT order image and each confirmed Packaging bag only when set to `true`; `BAG_TAG_TRACKING_URL_BASE` is the QR URL prefix concatenated with the saved image ID. The backend awaits POST /print-bag-tag with a 10-second timeout using the same print server credentials; failures are logged as `bag_tag_print_failure` and leave the save response unchanged.

Payments are a ledger. `POST /api/payments` appends a staff-recorded payment as `VERIFIED`, so it
counts toward the invoice at once; an invoice's paid amount, balance and `PAID` status are derived
from `VERIFIED` rows, never set on the invoice. `PATCH /api/payments/:paymentId` reviews only a
`PENDING` row (for example a slip the verifier could not read): `VERIFY` fills the amount and sets
`VERIFIED`, `REJECT` sets `FAILED` and requires a note. Staff notes are appended to the existing
note. Rows are never deleted, and any non-`PENDING` row is final (409).

Laundry tag printing uses the collection endpoint POST /api/laundry-tag-prints.
The order detail page sends the customerIndex, the order header quantity (or staff-adjusted tag count), and one
sequence/tagId pair per physical piece. The backend validates and forwards the
complete print body to the shop service's POST /print-order-tags using the same
server-only Cloudflare Access credentials. Tag IDs are currently generated in
the browser and are not persisted; barcode lookup is not part of this route.
Forwarding failures remain opaque to the browser and are logged server-side as
`laundry_tag_print_failure` JSON events. These events distinguish timeout, transport, HTTP,
JSON, schema, and count-mismatch failures and redact the print server URL and Access credentials.

## Environment and external state

The gateway leaves `portal` and `delivery-tracking` public. Outside the key-authenticated staff directory and secretary status routes,
the `staff` module verifies identity through
`authenticateIdentity`. Firebase ID tokens in `Authorization: Bearer` are verified using the
public keys for `FIREBASE_PROJECT_ID` and must carry a verified email.
The restricted `Staff` tab in `STAFF_SPREADSHEET_ID` is read through the authenticated Sheets
API, never GViz. The active allowlist includes `admin`, `staff`, `intake`, `customer_service`,
`delivery`, and `device` roles and is cached for 60 seconds. Successful staff POST and PATCH
invalidate that instance's cache; an older
in-flight read cannot repopulate the cache after invalidation.

`GET /api/auth/me` still requires an active allowlist entry (403 otherwise) and returns its
staffId, email, name, and role. The staff module receives the verified email and, when listed, the
active StaffMember. Unregistered verified identities can still register and request their own row.
Protected routes in other modules require approved staff through `authenticate`: missing or
invalid tokens return 401, and identities outside the active allowlist return 403. The approved
StaffMember is passed to the handler. Registry lookup returns 404 for unknown modules before
authentication; authentication completes before the registered module is loaded.

`x-api-key` resolves the SHA-256 hash of an `MWK-` key to an active StaffId. The gateway rejects
requests that send both `x-api-key` and `Authorization`. `POST /api/auth/key-session` exchanges a
key for a 12-hour HS256 Bearer token signed with `STAFF_SESSION_SECRET`. Key and session requests
resolve the same Staff row, including rows with blank email. `GET /api/staff/me` uses StaffId for
those credentials. Unknown keys and invalid sessions return 401. Missing or inactive Staff rows
return 403.

`POST /api/auth/staff-key` requires an active Firebase session. Staff can issue their own key,
and admins can also issue for another StaffId. The response returns the key once. Only its hash
and issue metadata go into the authenticated `Credentials` tab in `STAFF_SPREADSHEET_ID`. Issuance
clears the local credential cache. Other instances can accept the previous key or its sessions for
up to the 60-second cache window.

The invoice printing exception is `GET /api/invoices/:id`, with exactly two path segments.
It accepts an `x-print-api-key` header exactly matching the server-only `PRINT_API_KEY`, compared
with `crypto.timingSafeEqual` on equal-length buffers. An unset or blank environment key disables
this path. A matching key permits the request without a token and passes no StaffMember. Other
methods, invoice collection requests, and other modules still require approved staff.

`GET /api/work-transactions?from=yyyy-MM-dd&to=yyyy-MM-dd` requires approved staff. It reads the whole
WorkTransactions tab once and returns every row whose `created_at` falls in the inclusive Bangkok-day
period (shorter than 62 days). Each row carries `department`, derived from the job ticket id prefix
(`IRN-`, `WSH-`, …; null when unknown), and `staffId`, the worker credited: the row's own
`created_by` for EARN, and the same ticket's EARN `created_by` for ADJUSTMENT and VOID.

`GET /api/order-reports?period=day|week|month&date=yyyy-MM-dd` requires approved staff, reads the whole
OrderForm tab once and aggregates it in memory, including per-day detail in `days`; its rules are in `docs/features/orders/order-report.md`.

`GET /api/order-snapshots` requires approved staff and reads the whole OrderForm tab once, selecting only the list columns and timestamp, with no filters or pagination. It returns the order-list contract plus `createdAt`, drops blank order ids, trims customer ids, normalises date and timestamp fields, and sorts by received date descending (nulls last), then order id ascending. The order list and report share this uncached snapshot in the browser and reload it once per page activation. The browser adds a `request` sequence number to the URL so a reload after a write never joins an earlier in-flight GET; the server ignores it.

| Route | Authorization | Result |
| --- | --- | --- |
| `GET /api/staff/me` | Valid token | Own row including pending/inactive rows; 404 if absent |
| `POST /api/staff` | Valid token | Register own verified email; 201, or 409 for any existing email |
| `GET /api/staff` | Approved staff; verified identities without an approved StaffMember return 401 | All employee and device rows with nonempty Email, including pending and inactive profiles and legacy blank StaffIds |
| `GET /api/staff/directory` | Approved staff, AI service key, or secretary proxy key with assistant identity | Rows projected to `{ staffId, name, role, active, departments }`. Staff and secretaries receive active and inactive assistants for history names. The literal AI directory supplies assignment recipients and excludes assistants. |
| `GET /api/staff/:staffId/secretary-status` | AI service key only | Live Secretary eligibility with owner role when enabled and a reason otherwise. |
| `GET /api/staff/:staffId` | Active admin | Staff row, or 404 |
| `PATCH /api/staff/:staffId` | Active admin | Updated row, or 404; own role/active fields return 409 |

Admin routes return 403 for callers outside the active admin allowlist. There is no staff
self-edit route. `contracts/staff/staff-api.schema.ts` validates registration name, phone,
and address as required trimmed nonempty strings. Email comes only from the token. Admin
patches require at least one editable field and reject Email/StaffId and unknown fields;
startDate is a valid `yyyy-MM-dd` date or an empty string. Invalid bodies return 422.

The staff service maps columns by live header name and uses authenticated SheetsApiClient
reads with `UNFORMATTED_VALUE`, coercing text cells with `String()`. StartDate numeric serials
use whole days from the Google Sheets epoch (1899-12-30) with UTC arithmetic; valid
`yyyy-MM-dd` strings are preserved, and other values become empty strings. Read rows are
mapped directly without strict response-schema parsing so a bad cell cannot break all staff
reads and patches. Request bodies remain schema-validated. The login reader reads A:J and carries
departments on authenticated staff members. Missing or blank Departments cells yield an empty list.
Staff writes use `RAW` for every cell so phone numbers retain leading zeroes. Active is a native
boolean. Registration appends a full-width row with an unprefixed
`generateShortId()`, blank Role/Position/StartDate, and Active false. PATCH writes only the
provided columns. Rows with empty Email are absent from the employee roster and directory; legacy owner rows with empty StaffId
remain visible but cannot be addressed by an empty ID. Duplicate email lookup is
case-insensitive; Sheets provides no atomic unique-email constraint across concurrent requests.
See [Staff registration and management](../../features/staff/registration.md) for department mapping
and missing-column behavior.

### Secretary

The secretary has its own Staff row with the exact StaffId `AI-<owner StaffId>`, a display name,
role `assistant`, Active true, and a unique non-login Email. The Vercel gateway compares
`x-secretary-key` with the server-only `SECRETARY_PROXY_KEY` using a timing-safe comparison
and resolves `x-assistant-id` against the Staff sheet on every request. An unset or blank key
disables secretary access. The assistant and its owner must both be active. The owner must have
the `admin` role or an employee role.
Both StaffIds must occur exactly once, counting rows with blank Email cells. The literal legacy `AI`
row cannot own a secretary.
The owner's current role and Departments determine permissions. The assistant carries its own
Departments, and `onBehalfOf` carries the owner's Departments. Audit fields record the
secretary's own StaffId. Combining these headers with another authentication method, sending
`x-assistant-id` with the legacy service key, or failing identity resolution returns 403.

The gateway checks the following allowlist before loading the route module. Bodies contain only
the fields listed for that operation. The server adds the audit actor.

| Request | Allowed inputs and owner permissions |
| --- | --- |
| GET `staff/directory`, `customers/:id`, `appointments/:id` | Any eligible owner |
| GET `customers` | Any eligible owner, with `keyword`, `page`, `perPage` |
| GET `appointments` | Any eligible owner, with `appointmentDate`, `customerId`, `page`, `perPage` |
| GET `work-orders` | Any eligible owner, with `customerId`, `page`, `perPage`, `sortOrder` |
| GET `job-tickets` | Any eligible owner, with `orderId` or `laundryItemId`, plus `page`, `perPage`, `sortBy`, `sortOrder` |
| GET `job-tickets/department-work` | Any eligible owner, with `department` |
| GET `attendance` | Any eligible owner, with only `week` (string date); returns active attendance for that Monday-Sunday week. |
| POST `attendance/day-off` | Any eligible owner, with exactly `{ workDate }`; books `DAY_OFF` for `onBehalfOf.staffId`, with the assistant StaffId in `created_by`. |
| POST `job-tickets/complete-order` or `job-tickets/reopen` | Admin or employee assigned to the requested department. Both take `orderId` and `department`. Reopen also requires `reason` and `ticketIds`. |
| POST `job-tickets/complete-orders` | Admin or employee assigned to the requested department. Takes `department` and `orderIds` with 1 to 200 unique order IDs. |
| POST `appointments` | Admin. Required fields are `customerId`, `customerName`, `customerCode`, `phone`, `address`, `location`, `appointmentType`, `appointmentDate`, and `timeSlot`. Optional fields are `notes`, `vehicle`, `pickupOrderId`, `deliveryOrderId`, and `deliveryOrderIds`. |
| PATCH `appointments/:id` | Admin can reschedule with `appointmentDate`, `timeSlot`, and `status` set to `PENDING`, cancel with `status` set to `CANCELLED`, or replace links with only a `deliveryOrderIds` array. Any eligible owner can complete with `status` set to `COMPLETED`. |
| PATCH `work-orders/:id` | Any eligible owner, with only `status` set to `COMPLETED`. |

Appointment completion cascades to the stored delivery orders. Ordinary web requests
log downstream failures and return the appointment. AI and secretary requests return 500
after a downstream failure, with `appointmentId` and `failedOrderIds` in the error details.
The details also include `orderId` for a single linked order. Sending COMPLETED again
retries the cascade. Secretary ticket close awards no score.
A reopen VOID records the secretary as creator and credits the original EARN subject.

Secretary day-off booking uses the same rules as self-booking: tomorrow through today+14 inclusive
in Bangkok, one active row per owner/date, one `DAY_OFF` per date, and one `DAY_OFF` per owner
per Monday-Sunday week. The owner must be an admin or have an employee role. An assistant without
`onBehalfOf` cannot book. Attendance admin create (`POST attendance`), PATCH and DELETE stay
forbidden through the proxy, including for admin owners. The existing Attendance columns are unchanged.

Assistant rows are excluded from Firebase identity, staff cards, device operators, employee
rosters, attendance records and day-off conflicts, KPI rankings, and active staff eligibility
for ticket provisioning and weight-photo checks.

App startup, the route guard and the preloaded data are described in
[App startup](../frontend/app-startup.md). Frontend writes record
the signed-in StaffId as actor, or `unknown` when signed out; `?by=` is ignored.

`FIREBASE_PROJECT_ID`, `STAFF_SPREADSHEET_ID`, and `STAFF_SESSION_SECRET` are server-only
environment variables. Staff key session signing and verification require a configured secret.

Repository getters are lazy, memoized module singletons. Each reads its workbook environment key on
first use; writable sheets also need `GOOGLE_SERVICE_ACCOUNT_KEY`. Server environment variables
never use `VITE_` prefixes.

The Google Sheets schema registry at `G:\My Drive\Magicwash\Database\GoogleSheets\*.json` is
read-only and is the single source of truth, shared by other projects. When the live sheet
conflicts with it, stop and have the user update the registry; never rewrite the registry to match
code. Do not alter the separate Python project's similarly named environment
variables or spreadsheet bindings.

## Stock-take routes

`StockTakes` and `StockTakeEntries` live in `JOB_TICKETS_SPREADSHEET_ID`. Provision both tabs
with the pending registry headers before deploying the guarded writers. The guard needs a readable
session tab and fails closed if it cannot read one.

| Method and path | Role | Request and effect |
| --- | --- | --- |
| `GET /api/stock-takes` | Signed-in staff | Returns the active session or null. |
| `POST /api/stock-takes` | Admin | Accepts optional `notes` and opens a session if none is active. |
| `POST /api/stock-takes/scans` | Signed-in staff | Accepts `sessionId` and `scans`, returns the accepted normalized scans and number added to the open session, and lists rejected scans with the most recent order's route. A scan is rejected when the tag has live item tickets but none in the scanned department (Packaging for Packed). |
| `POST /api/stock-takes/close` | Admin | Accepts `sessionId` and ends scanning. |
| `POST /api/stock-takes/cancel` | Admin | Accepts `sessionId` and abandons the active session before any corrections have been applied. |
| `GET /api/stock-takes/report` | Admin | Requires the `sessionId` query parameter and returns order accounting, observations that need review, and skipped plans. |
| `POST /api/stock-takes/resolutions` | Admin | Accepts `sessionId` and `resolutions` for a closed session. |
| `POST /api/stock-takes/preview` | Admin | Accepts `sessionId`, supersedes prior plans as needed, and saves the current plan for a closed session. |
| `POST /api/stock-takes/apply` | Admin | Accepts `sessionId`, preflights, writes and reads back `JobTickets.updateMany`, marks entries applied or skipped, and keeps the session closed. |
| `POST /api/stock-takes/finish` | Admin | Accepts `sessionId`; from `OPEN` or `CLOSED` it closes the count, applies any pending plan, previews and applies every remaining scanned garment, and marks the session applied. The page uses only this and cancel. |

Actor fields come from the session. The repositories stamp session opening and entry creation and
stamp updates to plan state. Preview fixes ticket timestamps for retry verification. Apply
writes only live ITEM tickets and does not create WorkTransactions. The stock-take API has no row
edit, delete, or session list operations.

The freeze returns HTTP 409 with `STOCK_TAKE_ACTIVE` on job-ticket advance, start-order,
complete-order, reopen and PATCH, packaging confirm, bag-item POST, WEIGHT image POST, laundry-photo
POST, PATCH and reassign, work-order POST and PATCH, all intake writes, and order-garment POST and PATCH.
Packing confirm also covers its own bag images. See the [stock-take design](../../plans/stock-take.md)
for review, preflight, and operational boundaries.

## Order intake routes

The gateway registers all five routes on the existing Vercel catch-all function. Every request
requires an active staff session. Audit actors come from the session, and the stock-take freeze
applies to these writes. Header fields are `receivedDate` and `dueDate` (`yyyy-MM-dd`),
`serviceType`, optional `note` and optional `orderName`. The garment shape is
`{ tag, imageUrl }`, with an eight-character base62 tag and an HTTPS download URL for this
Firebase project's Storage bucket.

| Request | Body | Success response data |
| --- | --- | --- |
| `POST /api/order-intakes` | Header fields, `customerId`, `garment` | 201 `{ orderId, photoId }` |
| `POST /api/order-intakes/:orderId/garments` | `{ tag, imageUrl }` | 201 `{ photoId }` |
| `DELETE /api/order-intakes/:orderId/garments/:photoId` | Empty | 200 `{ photoId }` |
| `POST /api/order-intakes/:orderId/approve` | Header fields, `items: [{ itemId, tags }]`, `images: [{ imageType, imageUrl }]` | 200 `{ orderId, status, ticketsCreated, failed }` |
| `POST /api/order-intakes/:orderId/cancel` | Empty or `{}` | 200 `{ orderId, status: "CANCELLED" }` |

Start appends a PENDING header then a LaundryPhotos row. If the header exists and the first
photo save cannot be confirmed, the error includes `details.orderId` for photo retry.
The other four routes require PENDING (409 otherwise, 404 for an unknown order).
Adding a tag already on a live photo returns 409. The photo delete stamps `deleted_at`
and `deleted_by`; cancellation retains photos. Approval accepts DOCUMENT and BELONGING
images and requires active items with every live photo tag assigned exactly once (400 on
invalid coverage). It writes the header, batches lines, batch-links photos, and appends images
before calling the work-order approval service with the saved lines and photos. An OrderImages
failure still allows approval. See the reported status and failed stages to recover from a
partial write. An order with existing item lines is finished from order detail.

The pending-order and tag checks use fresh Sheets reads. Writes across sheets are sequential,
and Sheets cannot enforce atomic uniqueness across Vercel instances. See the
[Intake form](../../features/orders/order-intake-form.md) for the staff workflow.

## Backend verification

Run relevant `tests/server/` dry tests with `npx tsx <path>` and run `npm run typecheck:api` for
every backend change. Type-only tests are enforced by `typecheck:api`, not `tsx`. Before deploying a
sheet contract change, run:

```sh
node --env-file=.env.local --import=tsx/esm tests/server/integration/sheet-column-parity.ts
```

Also run `git diff --check`. A green typecheck and dry tests do not prove live sheet parity or
production ESM resolution.

## Comments

Comments document durable decisions, invariants, and dangerous constraints. Do not put phase
numbers, plan status, future wiring claims, or other expiring project status in source code. Update
comments that describe changed behavior in the same change; prefer an executable guard or test when
the rule can be enforced.

## Write actors and shared devices

Handlers replace request-body actor fields with the resolved `req.staff.staffId` before invoking services. Unauthenticated actor-bearing writes return unauthorized. Existing request schemas stay unchanged: callers may still send actor fields, but those values are ignored. The shared CRUD route factory declares create/update actor fields per module; workflow handlers use the same session-actor helper. Payment creation/review and invoice creation/status updates pass the StaffId as a separate service argument instead of using fallback actors.

This applies to job-ticket start-order, advance, and update; packaging confirmation; before/after photo creation, update, and reassignment; order images; work orders; order-item creation, update, and quantity reassignment; bag items; customer registration/update; packages; issue reports; appointments; customer-package purchases and package transactions. WashQueue and complete-order retain their existing session-derived actors. Read-only modules and print submissions have no persisted actor field to replace. Staff registration and management use authenticated Google identity and admin checks rather than a client actor.

Device sessions resolve `X-Operator-Id` through active Staff rows outside auth/staff routes. The operator's request role is capped to staff. Without an operator only GET is allowed. See [shared-device operator flow](../../features/staff/shared-device.md).

## Staff secretary administration routes

`GET /api/staff/secretary/:staffId` and `PATCH /api/staff/secretary/:staffId` are Firebase
admin-only nested routes in the existing staff module, dispatched through `api/[...path].ts`.
No additional Vercel function is created. PATCH accepts `{ active: boolean }`; response data is
`{ staffId, assistantId, exists, active }`. The owner ID is the final path segment, following the
existing `nestedItem` convention. These routes are outside the AI and secretary service-key
allowlists. See [Staff administration](../../features/staff/registration.md#secretary-administration)
for validation, persistence and idempotency; contracts are in `contracts/staff/staff-api.schema.ts`.
Language/Codex settings GET and POST belong to MagicwashAI at `/secretary/settings`, not Vercel.

MagicwashAI's main container reads `GET /api/staff/:staffId/secretary-status` through the same
catch-all. It sends its `WEBAPP_SERVICE_KEY` as `x-service-key`; Vercel compares it with
`AI_SERVICE_KEY`. This route requires the service key and has no Staff actor. It reads Staff live
using the same eligibility check as Secretary identity resolution and sets `Cache-Control: no-store`.
Success data is `{ enabled: true, role }` for an admin or employee role, or `{ enabled: false, reason }`, where
`reason` is `owner-missing`, `owner-inactive`, `assistant-missing`, `assistant-inactive`,
`duplicate-rows`, or `wrong-role`. A sheet read failure returns 5xx so MagicwashAI can retry.
