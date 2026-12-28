# Job tickets — API contract

Module `job-tickets`. Reads and writes the `JobTickets` tab in the job-tracking workbook
(`JOB_TICKETS_SPREADSHEET_ID`). ITEM rows give one garment one ticket
for every task step in its service route. A task is identified by `taskCode`, which is the `task_code` of a
`WorkRates` row and belongs to one department. A route may hold several tasks in the same department;
today every route holds exactly one task per department, so a garment still has one ticket per department.

The order and order-item `serviceType` only select the route. It is not copied onto the ticket.
Routes are fixed by `serviceType`, each step written as department (`stepNo`) `taskCode`:

- `WASH` — Washing (1) `WSH-STANDARD`, Folding (2) `FLD-STANDARD`, Packaging (3) `PCK-STANDARD`
- `WSIR` — Washing (1) `WSH-STANDARD`, Ironing (2) `IRN-STANDARD`, Packaging (3) `PCK-STANDARD`
- `DRCL` — DryCleaning (1) `DRC-STANDARD`, Ironing (2) `IRN-STANDARD`, Packaging (3) `PCK-STANDARD`
- `IRON` — Ironing (1) `IRN-STANDARD`, Packaging (2) `PCK-STANDARD`

Tagging is not part of a route: its ticket at step 0 uses `TAG-PHOTO`. `LOG-STANDARD` is reserved for
Logistics, which no route uses yet. Task variants (machine, hand, carpet, shoe) and a Packaging split are not implemented.
WEIGHT order photos create Completed ORDER tickets at step 0 for `PCK-WEIGHT-KG`, with a blank
`laundry_item_id` (read as nullable `laundryItemId`). Department boards show only ITEM tickets.

## `GET /api/job-tickets`

The generic list query accepts `keyword`, `page`, `perPage`, `sortBy`, and `sortOrder`, plus optional
exact filters for `orderId`, `laundryItemId`, `department`, and `status`.
`sortBy` accepts `createdAt`, `stepNo`, `dueDate`, or `completedAt`; `completedAt` maps to the physical `completed_at` column.

Each list item exposes the physical columns in camelCase and includes nullable `customerName` and
`customerIndex` display labels from the server's Customers lookup. Missing customer IDs and label
lookup failures return null labels. `taskCode` is nullable: a ticket created
before task codes existed and not yet backfilled returns `null`, and the API never derives a task from
an old service code. Audit, scan, completion, evidence, and soft-delete fields are nullable strings.
The response carries no task display name; clients show `taskCode` itself.

`started_by` (`startedBy`) records who started the ticket. It is written once together with a
missing `started_at`, including direct completion, and never replaces an existing starter. It is
null on tickets started before this column existed. The column follows `work_minutes`.
`scanned_by` (`scannedBy`) records who completed the ticket and is written only in a patch setting
status to Completed. Rows written before 2026-10-23 may instead hold whoever last moved the ticket.
Starting work leaves `scanned_by` unchanged; `updated_by` keeps its existing behavior.

`item_id` (`itemId`) references `Items.id` in the catalog. When creating a Tagging or route-step
ticket, approval copies the trimmed `OrderItemForms.item_id` from the garment's linked order item.
ORDER tickets and garments with a missing link or blank catalog item ID have a null value.
The column is last, after `started_by`.

New ticket ids are deterministic: `XXX-<orderId>-<laundryItemId>-<taskCode>`. Department prefixes are
`TAG`, `WSH`, `DRC`, `IRN`, `FLD`, `PCK`, and `LOG` for Tagging, Washing, DryCleaning, Ironing, Folding, Packaging, and
Logistics respectively; the prefix is the department, not the start of the task code. Tickets created
before task codes keep their id `XXX-<orderId>-<laundryItemId>`, which is never rewritten.

## `GET /api/job-tickets/department-work?department=X`

Requires a valid JobTicket `department`. Unknown query keys are ignored. One unpaginated GViz query
reads that department's JobTickets rows. The success envelope contains the same list items as the
generic list, with customer display labels supplied by the shared lookup.

Without a date, an order qualifies when any live ticket in that department is Pending or In
Progress, or was Completed on or after today in Bangkok. The response includes all live,
non-Cancelled tickets of qualifying orders in query order, including older Completed tickets.

An optional `date=YYYY-MM-DD` must be a valid calendar date. With it, an order qualifies when a
non-deleted, non-Cancelled ITEM ticket in the department matches the day. A ticket matches one day
before its due date, on its start date once it has left Pending, or on its completion date.
The endpoint returns all non-deleted, non-Cancelled tickets in that department for qualifying
orders, in query order. Historical dates use the same selection rules.

## `GET /api/job-tickets/:id`

Returns the full camelCase ticket row.

## `PATCH /api/job-tickets/:id`

The request accepts only `status` and `updatedBy`. This is the direct ticket maintenance endpoint;
department work uses the shared transition below. A Completed patch records `updatedBy`
as the completing `scanned_by` actor; other statuses leave `scanned_by` unchanged.

## Shared department transition

Start all pending, department batch advancement (including Logistics), and Packaging Confirm share
`JobTicketTransitionService`. Only Start and advance in Washing, DryCleaning, Ironing, Folding, and Packaging
opt into route sync. Other callers and tickets ineligible for route sync retain their existing
transition policy. Legacy gating reports `earlier_unfinished` and names the lowest earlier
unfinished department. Packaging Confirm accepts Pending or In Progress for direct completion.
The scanner queues tickets for `/advance`.

Route sync uses one authenticated JobTickets snapshot filtered to the requested orders, including
live Completed rows. Order IDs are strings, garment tags use `normalizeGarmentTagId`, and timestamp
cells are normalized, including numeric Sheets serials. A live ITEM target needs a nonblank
normalized tag and a numeric step. Validate ticket/order pairs, department, and source status
before grouping by order and normalized tag. The lowest step wins, with ties broken by ticket ID.
Other eligible requests in the group are skipped as `same_garment`. A Completed route target is
skipped as `already_completed`.

Earlier Pending and In Progress steps become Completed. Their completion and missing start times
are stamped and `updated_by` records the actor. Their start and scan actors are retained, and no EARN
is written for them. Later In Progress steps return to Pending with blank start time, starter and
completion time. Notes append `auto-complete <timestamp> <actor>: <Department> scan` or
`reset <timestamp> <actor>: <Department> scan`. An earlier Cancelled or later Completed step blocks
the entire garment with `earlier_cancelled` or `later_completed`.

If any plan has a reset, a second authenticated JobTickets snapshot rebuilds the full routes before
writing. A change to the plan, route membership, or planned rows' status, start, completion or update
timestamps drops that garment with `status_changed`. Plans without resets use one read. At final
validation, planned non-Packaging moves or Packaging resets trigger a single authenticated BagItems
read. A row with the same order and normalized tag blocks the plan with `bagged`, except for a
Packaging target that only moves steps forward. Accepted patches use one `updateMany`. A concurrent
write that lands after the last check can still be overwritten.

## `POST /api/job-tickets/start-order`

The request accepts nonempty `orderId`, `department`, and `scannedBy`. It selects live Pending
tickets for that order and department. Pending tickets without tags are counted in
`skippedWithoutTag`. Eligible tickets start together and retain an existing start timestamp.

The unwrapped HTTP 200 `completed` response includes `advanced` entries with ticket and garment IDs,
`In Progress` status, and nullable `startedAt` and `startedBy`. Its `blocked` entries contain the ticket
and garment IDs, blocking department and optional reason. The `autoCompleted` and `reset` arrays hold
`{ ticketId, department, laundryItemId }` entries. Counts include `skippedWithoutTag`,
`skippedSameGarment` and `skippedStatusChanged`. A write failure returns `write_failed` with
`certainty`, `blocked` and `skippedWithoutTag`. Rejections return HTTP 502 and unknown outcomes return HTTP 500.

## `POST /api/job-tickets/advance`

The request names a department, a source status of `Pending` or `In Progress`, a nonempty staff actor
and 1–200 ticket/order pairs. Each pair may include `observedStatus` of `Pending` or `In Progress`.
IDs and actor are trimmed and repeated ticket IDs are processed once. Missing, deleted, and
wrong-department tickets are `not_found`. Changed source statuses are `status_changed`.

Pending advances to In Progress. The In Progress tab completes In Progress tickets, or Pending
tickets that qualify for route sync and were explicitly observed as Pending. Legacy advance reads
open statuses in chunks of up to 50 orders and reads an order in full if a requested ticket is
missing from the open results.

The target retains its existing start time, or receives one with the starter when missing. Completion
stamps completion time and records the scan actor. The update actor is recorded on either hop.
Each completed target with finite numeric work minutes earns one WorkTransactions EARN credited
to the staff actor. `scoreFailed` counts failed score writes and the page reports those failures.
Ticket completion still succeeds if score writes fail.

The unwrapped HTTP 200 `completed` response lists `advanced` entries with ticket ID, nullable
garment ID, status, and nullable start, starter, and completion fields. It also has `autoCompleted`
and `reset` arrays of `{ ticketId, department, laundryItemId }`, `blocked` entries with ticket ID,
nullable garment ID, blocking department and optional reason, `skipped` entries with ticket ID and
reason, and the nonnegative `scoreFailed` count. A write failure returns `write_failed` with
`certainty`, `blocked` and `skipped`. Rejections return HTTP 502 and unknown outcomes return HTTP 500.

## `POST /api/job-tickets/complete-order`

Department closure accepts `{ orderId, department }`, with a trimmed nonempty order ID and
Washing, DryCleaning, Ironing, Folding, Packaging, or Logistics. Admins can close tickets in any of those
departments. Other eligible Staff roles can close tickets in their assigned departments. The scan
and update actor is always `req.staff.staffId`. The single-order service ignores request-body actors.

One `where order_id` read selects non-deleted Pending and In Progress tickets belonging to that
order and department. The department list and this action share `isDepartmentWorkTicket`:
garment departments use ITEM scope; Logistics uses ORDER scope and LOG-BAG. Missing garment tags
and legacy missing step numbers do not prevent closure. Packaging ORDER weight-photo credit,
other departments/orders, Completed, Cancelled, and deleted tickets remain untouched.

The transition core receives the read rows and opts into skipping both earlier-step gating and
score creation. Every selected ticket moves directly to Completed, retains its start time or
stamps it when missing, and stamps completion at the current Bangkok time. It writes one
`updateMany` for nonempty work and appends no WorkTransactions EARN rows. Existing transition
callers retain gating and scoring by default. Retrying already Completed tickets writes nothing.

The unwrapped HTTP 200 response is `{ kind: 'completed', completed, scannedBy }`, where each
completed entry contains `ticketId`, `status: 'Completed'`, `startedAt`, nullable `startedBy`, and `completedAt`.
`scannedBy` is the server actor used to patch shared frontend rows. Write failure returns
`{ kind: 'write_failed', certainty }`, with HTTP 502 for rejected and HTTP 500 for unknown
persistence. Failed responses do not claim closed tickets.

## `POST /api/job-tickets/complete-orders`

Batch department closure accepts only `department` and `orderIds`. Supply 1 to 200 nonempty
string IDs that are unique after trimming. The batch uses the same departments, permissions,
ticket selection, and audit actor as single-order closure.

The service reads JobTickets once and submits all eligible tickets in one `updateMany` call.
It skips earlier-step gating and awards no score. A batch with no eligible tickets makes no write.

The unwrapped HTTP 200 response contains `kind` set to `completed`, `scannedBy`, and `results`.
Each result contains the `orderId` and a `completed` array with the same fields as single-order
closure. Results follow the request order, including an empty array for each unknown order or
order without eligible tickets. A write failure returns one `write_failed` response with `certainty`
for the whole batch. Rejected writes return HTTP 502 and uncertain writes return HTTP 500.

## `POST /api/job-tickets/reopen`

Admins can reopen tickets in any department by sending `{ orderId, department, ticketIds, reason }`.
The actor comes from the authenticated Staff session.

Reopen requires a trimmed nonempty orderId, a JobTicket department, one or more nonempty ticket IDs
(deduplicated after trimming), and a trimmed nonempty single-line reason. Unknown body
fields return 422. Missing, deleted, wrong-order, and wrong-department tickets are skipped as
`not_found`; statuses other than Completed are skipped as `status_changed`, except retry reconciliation
below. A non-deleted ticket in the same order with the same nonempty garment tag and higher stepNo
blocks when In Progress or Completed, including later tasks in the same department. The earliest
such step supplies blockedByDepartment. Other orders, tags, deleted rows, Pending, and Cancelled
later steps do not block.

Each eligible ticket's unreversed WorkTransactions EARNs receive one VOID apiece, with negated
minutes, created_by set to the actor, and notes `earn:<EARN id> reopen: <reason>`. A linked VOID
reverses only that EARN. Any VOID without a matching EARN link on that ticket blocks the ticket as
`legacy_void` for manual review. A ticket without EARNs needs no VOID. All required VOIDs for a ticket
are appended before its ticket update. The update sets Pending; clears started_at, started_by,
completed_at, and scanned_by; records updated_by; and appends
`reopen <Bangkok yyyy-MM-dd HH:mm:ss> <actor>: <reason>` to existing notes. Other fields are retained.

Retries read current tickets and the ledger. Pending with a final reopen notes line counts as
`already_reopened`: remaining unreversed EARNs are still voided, but there is no second ticket write or later-step gate.
Completed tickets with previously committed VOIDs reuse those reversals. A new completion earns
again normally; reopening A's completion then B's completion reverses each EARN once and attributes
each linked VOID to its EARN's staff. Older VOIDs retain the reader's first-earner fallback.

The response is unwrapped `{ kind: 'completed', results, voidsWritten }` (200), or
`{ kind: 'write_failed', certainty, results, voidsWritten }` (502 rejected, 500 unknown).
Each results entry contains ticketId and outcome `reopened`, `already_reopened`, `blocked`, or
`skipped`. Blocked entries include reason `later_step` (and blockedByDepartment) or `legacy_void`;
skipped entries include `not_found` or `status_changed`. voidsWritten lists `{ id, ticketId, earnId }`
for acknowledged VOID appends in this request, including known committed appends whose readback failed. Processing stops at the first write failure; results
retain only previously resolved tickets and make no success claim for the failed or unprocessed
tickets. Unknown writes may have committed; retry the same request to reconcile. Sheets offers no
cross-request transaction or lock, so concurrent reopens of the same ticket must be avoided.

## Weight photo credit

After a WEIGHT order image is appended (also by Packaging Confirm, once per bag), one ticket uses id
`PCK-<orderId>-<orderImageId>-PCK-WEIGHT-KG`, Packaging, ORDER scope, and step 0. Start and
completion timestamps use the image creation time in Bangkok. Start, completion, update, and creation actors
are the photographer; evidence is the stored image path. Customer, order name, due date, and notes
come from OrderForm; special instructions are null because the header has no such field.
Work minutes are positive finite kg times the Packaging rate for `PCK-WEIGHT-KG`, or null when
quantity or rate is unavailable. Finite minutes earn one EARN for the trimmed photographer only
when they match an active StaffId. Existing ticket ids are skipped. Ticket or EARN failures are
logged, never retried automatically, and leave the image response unchanged. Other image types
create no ticket or credit. Image editing and deletion are outside this workflow.

## Bag logistics tickets

Each saved WEIGHT image provisions `LOG-<orderId>-<orderImageId>-LOG-BAG`, with task LOG-BAG,
Logistics department, ORDER scope, step 0, and blank laundry item id. Existing ids are skipped.
Customer, order name, due date, and notes come from OrderForm exactly as Packaging does; special
instructions are null. Evidence uses the image path; creation and update actors use the photographer.
Status starts Pending, with null start time, started_by, completion time, scanned_by, and work minutes. No rates, staff,
or WorkTransactions are read or written. Provisioning failures are logged and never fail the image save.

An order updated to COMPLETED closes every open non-deleted ticket in one updateMany, across all
departments and scopes. Pending and In Progress become Completed at the current Bangkok time,
with that same start time and started_by only when the start time is missing, preserving any
existing started_by. The request actor is recorded as scanned_by and updated_by; no EARN is written. Read/write failures are logged without changing the order response.

## Provisioning

Tickets are provisioned after a work-order status write succeeds with `APPROVED`. The service reads
the order's live OrderGarments rows, or its LaundryPhotos rows when there are none, resolves each
row's `orderitem_id` against that order's OrderItemForms, and
uses the order service type only when the referenced line cannot be resolved. It then reads existing
tickets and appends every missing `(laundryItemId, department, taskCode)` ticket in one batch.
Existing tickets are never renumbered. A garment whose step 2 already belongs to another department
(WASH orders approved before Folding existed, with Packaging at step 2) gets no Folding ticket on
re-approval, because two tickets on one step break gating;
`scripts/one-off/backfill-jobtickets-folding.ts` moves Packaging to step 3 and adds Folding: Pending, or Completed without KPI when the garment already reached Packaging or a bag.
Each new ticket's `work_minutes` is the `minutes` of the active WorkRates row whose `task_code` is the ticket's `taskCode` and whose `department` matches the ticket. It is left blank when no such row exists, the code is duplicated, or WorkRates cannot be read (approval still succeeds). Minutes are stored on the ticket and never recomputed when WorkRates later changes.
Each new department ticket defaults `photoEvidenceUrl` to the first non-empty image for its garment tag (the registered LaundryItems image for OrderGarments rows, otherwise `LaundryPhotos.image_url`), or null when none exists.

Approval also creates one Tagging ticket at step 0 per distinct non-blank tag whose
LaundryPhotos `created_by` matches an active StaffId. The first matching photo author is the
tagger. This ticket is already Completed, with start and completion times set to the approval
time and start/completion/update actors set to the tagger. It is created even for an unsupported service. Routed tickets remain Pending at steps 1 onward. Old photo authors
that are not active StaffIds create no Tagging ticket or score. After the ticket batch succeeds,
each new Tagging ticket with finite work minutes earns one WorkTransactions EARN row credited
to the tagger. Existing Tagging tickets are skipped and earn no additional score on re-approval.

Repeating an `APPROVED` update is safe for already-created tickets and fills tickets for garments that
were tagged later. An existing ticket occupies its garment, department, and `taskCode`. A ticket whose id
is the old form `XXX-<orderId>-<laundryItemId>` and whose department matches its prefix also occupies that
department's default task (`TAG-PHOTO`, `WSH-STANDARD`, `DRC-STANDARD`, `IRN-STANDARD`, `FLD-STANDARD`, `PCK-STANDARD`,
`LOG-STANDARD`), whatever its `task_code` cell holds, so approvals made before task codes are not repeated
and Tagging is not scored twice. It never suppresses a different task in the same department. A new ticket
is also skipped when its id already exists. An old ticket is not retrofitted with extra tasks. A garment with a missing tag or unsupported service type is reported as skipped for routing; an unsupported service can still receive its Tagging ticket.
The order status is never rolled back when the ticket batch fails.
