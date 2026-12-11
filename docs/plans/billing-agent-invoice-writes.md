# Invoice drafts and the billing role — plan

Status: revised 2026-12-11 after an independent review, not started. Supersedes the 2026-12-07
version (split routes on `/invoices`). Reverses the 2026-11-25 decision in
[billing-assistant.md](billing-assistant.md) that the billing assistant never creates an invoice.

## Owner decisions

- 2026-12-07: the billing account creates, edits and cancels invoices only while they are pending.
  A person approves a pending invoice; after approval the billing account can only read it.
- 2026-12-07: no Finance role for people yet; only admin issues bills.
- 2026-12-11: the billing account must not hold `customer_service`: that role creates customers,
  edits orders, closes tickets and spends package credit. It gets its own role: reads plus invoice
  drafts only.
- 2026-12-11: drafts get their own resource, `/invoice-drafts`, instead of changing `/invoices`.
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
  - `billing` reads: customers (list, detail), work orders (list, detail), order items (list,
    detail; work-order detail reads only the first 500 lines, so the agent pages `/order-items`),
    order garments, laundry items, laundry photos, order images, after photos, laundry item photos,
    invoices (list, detail), invoice items, price list, and the staff reads every role already has
    (`/staff`, `/staff/:id`, `/staff/directory`, `/staff/me`). No write route.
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

## Stage 2 — `/invoice-drafts`

Drafts use the existing `Invoices` / `InvoiceItems` tabs with status `DRAFT` (in the sheet contract,
never written today) and share `InvoiceService` validation and totals. `/invoices` and
`/invoice-items` stay issued-facing; admin's create page still issues in one step.

| Route | Does | Rule | Table |
|---|---|---|---|
| `GET /invoice-drafts`, `GET /invoice-drafts/:id` | read drafts | `DRAFT` only | admin, billing |
| `POST /invoice-drafts` | create | always `DRAFT` | admin, billing |
| `PUT /invoice-drafts/:id` | replace header + lines | `DRAFT` only | admin, billing |
| `POST /invoice-drafts/:id/cancel` | cancel | `DRAFT` only | admin, billing |
| `POST /invoice-drafts/:id/approve` | issue | `DRAFT` → `ISSUED` | admin |

### Must be designed before the first draft write

- **Order reservation on the server.** Today nothing on the server stops two invoices for one
  order: `create` checks only the invoice number, then overwrites `OrderForm.invoice_id`. Add one
  server rule used by admin issue, draft create, replace, cancel and approve: an order in a live
  `DRAFT` or `ISSUED` invoice cannot be billed again. Cancel releases it. `OrderForm.invoice_id` is
  written on draft approve and on admin one-step issue, never on draft create, so an order never
  advertises a pending bill.
- **Line replacement.** `InvoiceItems` is append-only and has no delete. `PUT` needs a concrete
  strategy (e.g. a line generation or a soft-delete column) so old and new lines are never summed.
- **State races and retries.** Status updates today read then write. Edit and cancel must not race
  approve; retries after an unknown outcome must be idempotent; approve must recover when the
  status commits but order linking or view sync fails.
- **Never-issued vs issued cancellation.** A cancelled draft must stay out of every issued-facing
  read; mark it distinctly (e.g. a separate status or an issued-at field) rather than reusing
  plain `CANCELLED`.
- **Invoice number.** Assigned at draft create (owner decision; numbers are random, so cancelled
  drafts leave no gaps); set the issue date on approve. Make uniqueness real: today's preflight is advisory and the
  header append does no duplicate check.
- **Draft contract and review.** Today's proposal carries several orders, several order items per
  line, unpriced lines and evidence; the create contract has one source order and numeric prices.
  Decide what a saved draft supports, what must be resolved before approve, and give the draft link
  a detail/edit page showing its evidence, not only an approve list.

### Draft isolation

Every reader below must exclude never-issued rows (server-side, before pagination) before a draft
can be written:

- `/invoices` list, detail and totals; the customer invoice tab. No `status=DRAFT` on `/invoices`
  (the table ignores query strings, so it would open drafts to every reader of `/invoices`).
- `/invoice-items`.
- Print: the print route and the printer's detail read (MagicwashInvoice).
- Payments: create, verify and slip recording accept only an issued invoice, including the React
  customer portal's `verify-slip`; ordinary payment reads never show a payment linked to a draft
  as collectible.
- Customer portal (Vue source reader and React `InvoicesView` path, including its Apps Script
  fallback), and what the deployed `InvoicesView` rebuild writes.

### MagicwashAI in Stage 2

- The billing role gets `GET /invoice-drafts`, `GET /invoice-drafts/:id`, `POST /invoice-drafts`,
  `PUT /invoice-drafts/:id` and `POST /invoice-drafts/:id/cancel`, never approve; the request tool
  allows writes.
- น้องออกบิล writes drafts instead of chat-card proposals and replies with the draft link.
  Interrupted turns check for a committed draft before retrying.

## Open questions

- Role id `billing` and label — owner to confirm.
- Notify the admin when a draft is created (push/DM)?
