# Invoice drafts and the billing role — plan

Status: revised 2026-12-11 after an independent review, not started. Supersedes the 2026-12-07
version (split routes on `/invoices`). Reverses the 2026-11-25 decision in
[billing-assistant.md](billing-assistant.md) that the billing assistant never creates an invoice.

## Owner decisions

- 2026-12-07: the billing account creates, edits and cancels invoices only while they are pending.
  A person approves a pending invoice; after approval the billing account can only read it.
- 2026-12-07: no Finance role for people yet; only admin issues bills.
- 2026-12-11: the billing account must not hold `customer_service`: that role creates customers,
  edits orders, closes tickets and spends package credit. It gets its own role: reads everything an
  employee can read, writes only invoice drafts.
- 2026-12-11: drafts are `DRAFT` rows in the existing Invoices tabs, written through `/invoice-drafts`.
  It is named for the data, not the caller; any role granted it may use it.
- 2026-12-11: the invoice number is assigned when the draft is created; its month is the creation
  month. Approve keeps the number and sets the issue date.
- The webapp knows only Staff accounts and roles. No AI-specific code, gate or exemption.
- Agent instructions never list routes or rights; the agent discovers them from `/api/contracts`.

## Stage 1 — billing role, read only

Ships without any draft write. Goal: น้องออกบิล on the webapp API with its own read-only role.

### Webapp

- `GET /invoice-items` (built on `feat/invoice-items-route`) returns only lines of live `ISSUED`
  invoices, matching the evidence rule of today's GViz reader (`MagicwashAI src/billing/reads.js`
  `issuedLines`): status trimmed and compared case-insensitively, no `DRAFT`, `CANCELLED`, `VOID`
  or deleted headers, rows with a blank invoice number or line ID skipped. Drop `invoiceStatus`
  from the row. Lines of `CYCLE` invoices report no order, and an `orderId` filter never matches
  them. Update the branch's dry tests that expect draft lines and `invoiceStatus`.
- `GET /customers` keyword also matches the phone number: strip non-digits and any leading `66` or
  `0` prefixes (repeated, so `+66 (0)…` works) from both sides, substring match, before pagination;
  skip the phone comparison when the normalized query is empty; existing text search unchanged.
- New employee role `billing` (label "Billing"): `employeeRoles` and `ROLE_LABELS`. The staff form
  picker and both Staff sheet parsers follow the enum. Until this ships, a Staff row with role
  `billing` is dropped from sign-in, so deploy before switching any row.
- Owner's permission table artifact, new version, then commit its exact export:
  - `billing` reads every route any employee role reads (owner, 2026-12-11: read everything, write
    only invoice drafts); routes that are admin-only for every role stay admin-only. No write
    route until Stage 2. Work-order detail reads only the first 500 lines, so the agent pages
    `/order-items`.
  - `customerService` gains `GET /invoice-items`. It already reads every invoice in full; the new
    route adds line IDs and search across invoices.
- Side effect to accept: `billing` counts as an employee role, so it is also eligible for
  employee-wide surfaces (employee chat, push, attendance), subject to the table.
- Tests: the gateway route/grant inventory fixture and the shared permission-table test follow the
  new export; add checks that `billing` reads the granted routes and gets 403 on writes.

### MagicwashAI

- Add `billing` to `EMPLOYEE_ROLES`. MagicwashAI has its own role checks for employee surfaces, so
  this makes the role eligible for team-agent chats, direct chat, assignments, Secretary and
  employee actions such as appointment or delivery completion; their webapp calls still go through
  the table. Billing chat stays admin-only.
- น้องออกบิล calls the webapp with `WEBAPP_KEY_BILLING` using the Secretary pattern: discover routes
  from `/api/contracts`, call through one generic request tool. The tool is GET-only for now.
- `checkBillingDraft` moves from GViz to the same API reads. Remove the billing GViz reader, the
  billing scripts except `photo.mjs`, `BILLING_SPREADSHEET_IDS` in the billing env allowlist, and the
  `/app/src/billing` and `/app/src/sheets` grants in `billing-launch.sh`. Same change: the
  Dockerfile and `test/billing.test.js` references to the removed reader, and
  `docker-entrypoint.sh` deletes the retired scripts from existing work volumes (it copies but
  never removes). The request tool's process gets `WEBAPP_KEY_BILLING` and `WEBAPP_API_URL`, and the
  launcher lets it read whatever the tool imports.
- `AGENTS.md` and the billing skill keep the job and business rules only; no route list.
- Chat-card proposals stay as today.

### Cutover order

1. Deploy webapp (role enum, `/invoice-items`, phone search, new table export).
2. Switch Staff row `AI-billing` to `billing`; wait out the 60-second Staff cache.
3. Check with the billing key: `/api/staff/me` shows `billing`; `/api/contracts` lists only the
   granted reads; a customer-service write (e.g. `POST /customers`) and `POST /invoices` return 403.
4. Deploy MagicwashAI and run real billing chats that cover: phone lookup, an order with more
   than one page of lines if one exists, exact citation IDs, older history pages, an effective
   price, and a legacy photo URL.

## Stage 2 — invoice drafts

Status: owner decision 2026-12-11, building. Drafts are ordinary rows in the existing `Invoices` /
`InvoiceItems` tabs with status `DRAFT` (already in the sheet contract). `/invoice-drafts` is plain
CRUD that only ever touches `DRAFT` invoices; an admin approves `DRAFT` → `ISSUED`. The agent is
told to use only issued invoices as pricing evidence; no extra filtering is built for it.

### Routes

| Route | Does | Table |
|---|---|---|
| `POST /invoice-drafts` | create a `DRAFT` invoice; the server assigns the number | admin, billing |
| `PUT /invoice-drafts/:id` | edit a `DRAFT` in place: header fields and lines, same number | admin, billing |
| `DELETE /invoice-drafts/:id` | soft-delete a `DRAFT` header (`deleted_at`, `deleted_by`) | admin, billing |
| `POST /invoice-drafts/:id/approve` | `DRAFT` → `ISSUED` | admin |

Drafts are read through the existing `GET /invoices` and `GET /invoices/:id`.

- Every write refuses a target that is not `DRAFT`; approve also accepts an already `ISSUED` target
  so a retry after an unknown outcome can finish the order link and view sync.
- Body of create and edit = the invoice create request without `invoiceNumber`; numeric prices.
- Number: generated on the server at create (`INV` + Bangkok `YYMM` + 8 random digits), checked
  unused with a fresh read. Approve keeps the number and sets `issued_date` to the Bangkok date.
- Edit replaces the draft's lines: hard-delete its item rows (never issued, no history to keep),
  append the new ones, update the header. `InvoiceItems` has no soft-delete column.
- Staff invoice list and detail skip soft-deleted headers.
- Create and edit refuse an order that already has another `DRAFT` or an `ISSUED` invoice.
- Drafts do not link `OrderForm.invoice_id` and are not synced to `InvoicesView`; approve does both.

### Readers

- Staff invoice list shows `DRAFT` with its label; detail hides payment for a `DRAFT`.
- Customer portal (Vue) skips `DRAFT`; `InvoicesView` never holds a draft.
- `/invoice-items` already returns `ISSUED` lines only.

### UI

- Invoice detail of a `DRAFT`: Approve (admin) and Delete draft buttons.
- Billing chat card: when the event carries the draft's number, an Open draft link to its detail.

### MagicwashAI

- `api.mjs` allows writes; the role table decides what is allowed.
- `AGENTS.md`: price from issued invoices only; create, edit or delete drafts with
  `/invoice-drafts`; report the draft number.
- The proposal keeps its evidence card and gains the draft number.

## Open questions

- Notify the admin when a draft is created (push/DM)?
