# Active Orders page

Status: implemented 2026-12-27. Current behaviour: `docs/features/orders/active-orders.md`.

## Goal

A read-only page, `/active-orders`, that shows where every unfinished order is. Status changes stay on
the department pages. The look follows the WashQueue page.

## Owner decisions (2026-12-27)

- Exactly five tabs: All, Washing, Ironing, Packaging, Ready.
- An order is in one department tab at a time. It moves to the next department only when every job of
  the earlier department is Completed.
- No action on this page changes a status.

## Stage rule

Input: orders whose status is PENDING, RECEIVED, SUBMITTED or APPROVED, and their job tickets.
Counted tickets: `scope = ITEM`, not deleted, not Cancelled, department Washing, DryCleaning, Ironing
or Packaging. Tagging, Logistics and ORDER-scope tickets are ignored.

The first matching rule wins:

1. Order status is not APPROVED → `BEFORE_APPROVE`.
2. No counted ticket → `NO_JOBS`.
3. A Washing or DryCleaning ticket is not Completed → `WASHING`.
4. An Ironing ticket is not Completed → `IRONING`.
5. A Packaging ticket is not Completed → `PACKAGING`.
6. Otherwise → `READY`.

A department without tickets is skipped by this rule. `BEFORE_APPROVE` and `NO_JOBS` orders appear only
in All. A finished or cancelled order leaves the page.

`completedJobs` / `totalJobs` count the tickets of the current stage only (Washing and DryCleaning
together). Both are 0 for `BEFORE_APPROVE`, `NO_JOBS` and `READY`. `dryCleaning` is true only in stage
`WASHING` when an unfinished DryCleaning ticket exists. Counts are jobs, the same unit as the rings on
the department pages.

Live check 2026-12-27 (214 active orders): Washing 50, Ironing 10, Packaging 96, Ready 39,
before approve 18, no jobs 1.

## API: `GET /api/active-orders`

No query parameters.

Contract `contracts/active-orders/active-order-api.schema.ts`:

```ts
export const activeOrderStageSchema = z.enum(['BEFORE_APPROVE', 'NO_JOBS', 'WASHING', 'IRONING', 'PACKAGING', 'READY'])

export const activeOrderRowSchema = z.object({
  orderId: z.string(),
  orderNumber: z.string().nullable(),
  customerId: z.string(),
  dueDate: z.string().nullable(),
  serviceType: z.string().nullable(),
  quantity: z.number().nullable(),
  stage: activeOrderStageSchema,
  completedJobs: z.number().int().nonnegative(),
  totalJobs: z.number().int().nonnegative(),
  dryCleaning: z.boolean(),
})
```

Response: `ActiveOrderRow[]`, sorted by `dueDate` ascending, null last, then `orderId`. `dueDate` is
`YYYY-MM-DD`.

Server module `server/modules/active-orders/` (`active-order.module.ts`, `active-order.service.ts`):

- Two parallel reads through `readRaw` and the repository `queryBuilder()` helpers:
  - OrderForm: `id, order_number, customer_id, due_date, service_type, status, quantity`, where status
    equals one of the four active values.
  - JobTickets: `order_id, department, status, deleted_at`, where scope is ITEM and
    department is one of the four counted ones. Measured: about 30,000 rows in about 2 s.
  - Predicates are written with `q.col()` and `q.lit()` joined by `or`; `.where()` supports equality only.
  - Cancelled and deleted tickets are removed in the service, not in the query: a GViz `<>` drops null
    cells, and a ticket with a blank status must count as unfinished.
- Raw cells are normalized before use, since GViz infers types: ids and order number to trimmed strings
  (blank order number becomes null, blank customer id becomes ''), quantity to a finite number keeping
  0 (else null), due date to `YYYY-MM-DD` through the existing sheet timestamp helper (else null).
  Every returned row passes `activeOrderRowSchema`.
- `readRaw` cannot return GViz aggregates, so counting is done in the service.
- The stage rule is a pure exported function in the service file. The frontend never recomputes it.
- Order ids are compared as trimmed strings. Rows with a blank order id are dropped.
- A failed read fails the request; no partial list.

Registration: `server/api/route-registry.ts` (lazy import), `api-catalog.ts`, and
`shared/permissions/permission-table.ts`. The permission row is added beside the `/contracts` row, not
in the exported JSON, with roles intake, customer_service, delivery and billing: the same as
`GET /work-orders`. The `staff` role does not see the page, as with Orders today.
`/api/active-orders` joins `NEVER_CACHE` in `src/shared/config/cache.ts`.

## Frontend data

`src/data/active-orders/active-order.service.ts`: `ActiveOrderDto` and
`getActiveOrders(): Promise<ActiveOrderDto[]>`, called with the API client's `deduplicate: false`.

`src/data/active-orders/active-order.store.ts`: `useActiveOrderStore()` returns
`{ orders, loading, error, load }`.

- `orders`: `ActiveOrderDto[] | null`, null until the first success.
- `load()` always starts a new request; a sequence number drops the older response.
- A failed load keeps the previous `orders` and sets `error`; a new load clears `error` only on success.

## Page

Files, all in `src/features/active-orders/`: `routes.ts`, `pages/ActiveOrdersPage.vue`,
`components/ActiveOrderCard.vue`, `active-order-view.ts` (pure helpers).

- Route `/active-orders`, name `active-orders`, permission `GET /active-orders`. Registered in the
  central router. Menu entry "Active Orders" directly below Orders, icon `pending_actions`.
- Layout: `ListPageLayout`, `GenericTabs` in the filters slot, one `ListContainer` titled with the
  active tab (`icon="pending_actions"`, `count-label="orders"`), with search and pull-to-refresh. The list is a `ul` with WashQueue spacing
  (`grid gap-2.5 px-3`).
- Tabs and counts: All, Washing, Ironing, Packaging, Ready. Counts are taken after the search, so staff
  see which tab holds the match.
- URL: `tab` (`washing`, `ironing`, `packaging`, `ready`; absent or unknown means All) and `keyword`,
  both changed with `router.replace`. The kept-alive page ignores queries of other routes, and writes
  no query unless the current route is `active-orders` (the search field emits after a delay).
- Search: customer fields through `matchesCustomerKeyword`, and `orderNumber`.
- Refresh: on activation, on returning to a visible tab, and every 2 minutes while active and visible;
  a timer tick is skipped while a load is running. Listeners and timer stop on deactivation.
- Order: server order, so the most overdue is first.

Card, modelled on `WashQueueRow` without swipe, photo or buttons other than the card itself:

- The card is one link to `order-detail`.
- Left column: `completed/total` as the main figure with the caption `jobs`; a `check` icon for Ready;
  a dash for the two stages without jobs.
- Middle: customer label (customer store, falling back to customer id); stage line in small uppercase
  (`Washing`, `Ironing`, `Packaging`, `Ready`, `Before approve`, `No jobs yet`) with a `Dry cleaning`
  badge when `dryCleaning`; meta line with order number, English service label (`serviceTypeLabelEn`) and `N pcs`, blanks left out.
- Right: due date, with a `BaseBadge` `Overdue` (`danger`), `Today` (`warning`) or `Tomorrow` (`info`). Bangkok day.
  No due date shows a dash.

States: `loading` and `error` go to `ListContainer` only while `orders` is null, because it replaces its
content for either. Five skeleton rows on first load; first-load error with Try again; a failed refresh,
also after an empty result, keeps the content and shows above the list "Could not refresh. Showing the last loaded list."; empty text "No active orders" for All,
"No orders in <tab>" for others, "No orders match this search" with a keyword.

## Work split

- Codex Sol: contract, server module, registry, catalog, permission row, cache policy, service, store,
  and their tests, including `tests/server/unit/api/permission-inventory.fixture.ts` and the
  permission-gateway test.
- Sonnet: the feature folder, router registration, sidebar entry, view-helper test,
  `tests/web/unit/shared/navigation/route-permission.dry-test.ts`, feature doc
  `docs/features/orders/active-orders.md` and its index line in `CLAUDE.md`.
- Both run at the same time. The contract, `ActiveOrderDto` and the store's `{ orders, loading, error, load }`
  above are frozen; Sonnet does not create or edit Sol's files. Combined gates run after both finish.
- Claude: line-by-line review, gates, and dispatching the browser check.

## Verification

- Dry tests: every stage rule, skipped departments, Cancelled and deleted tickets, blank status beside
  Completed jobs, cancelled-only jobs, mixed-service orders, Packaging completed while an earlier job is
  open, raw cell normalization, query text (ITEM scope only),
  id trimming, sort, a failed read; route registry; permission table per role; store sequence and failed
  refresh; cache policy; tab, search, count and due-badge helpers.
- `typecheck:api`, `typecheck:web`, `vite build`, `check:cross-feature-imports`,
  `check:scroll-regions`, the API contracts and permission dry tests.
- Live read compared with an independent count of the same sheets.
- Real browser at 375 px: tabs, counts, search, card tap and Back, typing
  a search and opening a card at once, first-load failure and retry, refresh failure, console clean.
