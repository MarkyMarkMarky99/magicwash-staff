# Display labels for roles without customer or work-order reads (group A)

## Problem

Commit `3502cd4c` (role table v11, live 2026-12-09) left the `staff` role without `GET /customers`
and `GET /work-orders`. Pages `staff` can open still join those reads in the browser, so they lose
labels staff need to know whose work it is:

1. Department Tickets (`DepartmentWorkPage.vue`): the join is gated by `can('GET','/customers')`
   (`:51`, `:98-108`); the card name shows the order id (`:684`) and the `CompletionRing` label
   shows `-` (`:690`). The scanner-gun notice reads the same `orderInfo` (`:353`).
2. Logistics bag page: joins the customer store at `useLogisticsBags.ts:29-30`; `OrderBagsView.vue:74-80`
   falls back to the customer id and `—`. Packaging bag page: joins at `packaging-bag-source.ts:55-56`
   and falls back at `:67-68`. `OrderBagSummary.vue:22` renders the index.
3. Packaging bag page: garment names fall back to `Item` because `loadItemNames` needs
   `GET /work-orders/:id` (`packaging-bag-source.ts:39-50`, `packaging-item-names.ts:24`).
4. Garment detail and the app-wide garment scan overlay: customer name shows `–`
   (`useLaundryItemDetail.ts:112`, `useAppGarmentScan.ts:55`).
5. Order photo library: the order-item list is empty, photos group under "No item"
   (`OrderPhotoLibraryPage.vue:66-73`). Gallery loads order items only for its reassignment picker,
   which goes to an error state when the detail read is denied (`OrderGalleryPage.vue:212`, `:250`).

## Decision

The backend prepares the display labels; the browser no longer joins the customer list for these
pages. Full `GET /customers` and `GET /work-orders` stay restricted as v11 defines them; the
Customers and Orders pages stay closed to `staff` with no route-guard change. The customer preload
for roles that have `GET /customers` stays: Orders, order intake and garment registration use it.

## Customer label lookup (server)

- New shared service `server/shared/customers/customer-label-lookup.ts` (used by the job-ticket and
  laundry-item modules): `customerId → { customerName, customerIndex }`.
- Built from one unpaginated `getCustomersRepository().read(...)` selecting `CustomerID`,
  `CustomerName`, `CustomerIndex`.
- Cache lifecycle copies `server/shared/auth/staff-list.ts`: 60 s expiry after a successful read,
  one shared in-flight request, no caching of a failed read (next call retries), and an
  `invalidate…` that stops an in-flight read from repopulating the cache.
- No re-query for an id missing from the map: both fields are `null`; the next read after expiry
  picks up new or renamed customers.
- If the Customers read fails, the ticket or garment read still succeeds with `null` labels and
  logs the error. A label failure never fails the primary read.
- `docs/architecture/backend/persistence.md` records this cache next to the staff-list one.

## Customer labels on job-ticket reads (points 1, 2)

- Both read paths add `customerName: string | null` and `customerIndex: string | null` to each
  ticket:
  - `GET /job-tickets/department-work` (current queue and date-filtered view): the projection in
    `job-ticket-department-work.service.ts:50` adds the two fields from the lookup.
  - `GET /job-tickets` collection read (Logistics with `orderId` + `department=Logistics`;
    Packaging with `orderId`).
- Schema split, same as garments: a new `jobTicketListItemResponseSchema` in
  `contracts/job-tickets/job-ticket-api.schema.ts` extends `jobTicketResponseSchema` with the two
  fields and backs only the collection and department-work responses. `GET /job-tickets/:id` and
  `PATCH /job-tickets/:id` keep the base schema. DB schemas do not change.
- Frontend:
  - `DepartmentWorkPage.vue` `orderInfo` reads the ticket fields and drops the customer-store join
    and the `can('GET','/customers')` gate. This covers cards, ring and scanner-gun notice.
    Fallbacks for every role: name `null` → order id; index `null` → `-`.
  - `useLogisticsBags.ts` and `packaging-bag-source.ts` read the ticket fields instead of the
    customer store, including Packaging's preview from rows already in the job-ticket store.
    `OrderBagsView.vue` is updated if the composable's return shape changes. Fallbacks:
    name `null` → order id; index `null` → `—`.

## Customer label on garment detail (point 4)

- `GET /laundry-items/:tagId` gets its own response schema: the laundry-item API schema extended
  with `customerName: string | null`. List, create and PATCH keep the shared schema unchanged.
- `getLaundryItem` (used by `useLaundryItemDetail.ts` and `useAppGarmentScan.ts`) parses with the
  detail schema.
- `changeType` keeps the `customerName` already on screen when it replaces the garment with the
  PATCH result.
- `useLaundryItemDetail.ts:112` reads `garment.customerName`; fallback `–`.

## Order-item labels (point 5)

- New read `GET /work-orders/:orderId/item-labels` →
  `{ items: Array<{ orderItemId: string; description: string | null }> }`.
  No prices, quantities, `createdAt` or customer data. Neither consumer (photo library, Gallery) needs more.
- Order: the same `createdAt`-ascending order the detail read returns, without exposing `createdAt`.
- Size: reuses the work-order module's order-item port (`listByOrderId`, page 1,
  `MAX_ORDER_ITEMS_PER_PAGE`), so the limit is the same as the order detail read today.
- Placement: a GET handler under `itemActions['item-labels'].collection` in
  `work-order.module.ts`; the gateway supplies the order id as `req.params.id`. The handler
  delegates to a work-order service function that validates the id and projects the order-item
  read. Response schema in `contracts/work-orders/`, registered in `api-catalog.ts`. The existing
  `/work-orders` registry entry and `api/[...path].ts` catch-all serve it: zero new Vercel functions.
- Grant: an app-owned row in `shared/permissions/permission-table.ts`, next to the `/contracts`
  grant: `{ method: 'GET', path: '/work-orders/:orderId/item-labels', roles: employeeRolesForTable }`.
  The pinned v11 JSON export is not edited. `permission-inventory.fixture.ts` gains the route.
  This is the only permission change.
- Frontend: `OrderPhotoLibraryPage.vue` and `OrderGalleryPage.vue` read this endpoint instead of
  `GET /work-orders/:id`.
- Known effect: with item labels loading, the photo library's move action and the gallery's
  reassignment picker become selectable for roles whose reassignment POST still returns 403. Gating
  those actions is group B; this change does not touch them.

## Packaging garment names (point 3)

- Owner decision 2026-12-10: Packaging no longer reads order items. New Packaging `ITEM` tickets
  copy the linked order line's `item_id` (`Items.id`) at approval (`work-order.service.ts:373-380`);
  it is `null` when the line is missing or blank, existing tickets are not backfilled, and Packaging
  `ORDER` tickets (weight photo) carry `null` by design. `GET /job-tickets` already exposes `itemId`, and every employee
  role already has `GET /items`.
- `loadItemNames` and its one-time per-order run are removed. Packaging loads `useItemsStore` on
  entry (as Department Tickets does at `DepartmentWorkPage.vue:133`) and derives names reactively
  from the loaded Packaging `ITEM` tickets and the Items store: tag → `ticket.itemId` →
  `displayNameTh`, through the existing `ticketItemLabel` helper (`ticket-item-type.ts:15`). Names
  fill in whichever of tickets or catalog arrives last; no `LaundryPhotos`, `GET /work-orders/:id`
  or item-labels request is made.
- The name shown is the catalog's current name, not the description copied at intake.
- Fallback stays `Item` for a `null` `itemId` or an id not in the loaded catalog, including an id
  beyond the Items store's 1,000-row page (`truncated`).
- The implementer measures how many live, non-deleted Packaging `ITEM` tickets with a garment tag
  have `item_id` empty, and reports it.
- `docs/features/job-tickets/department-work.md` (bag pages, `:150`, `:203`) is updated in the same
  change to describe the ticket/catalog lookup.


## Out of scope

- Group B (actions shown to roles whose write is denied), including photo move/reassign gating.
- Changing who can open the Customers or Orders pages.

## Verification

- `npm run typecheck:api`, `npm run typecheck:web`, `vite build`, existing unit tests,
  `git diff --check`.
- Server unit tests:
  - lookup cache: expiry, missing id → `null`, one shared in-flight read, failed read not cached
    and retried, invalidation during an in-flight read;
  - Customers read failure → ticket and garment reads succeed with `null` labels;
  - both job-ticket read paths return populated and `null` labels, including the date-filtered
    department-work view;
  - `GET /laundry-items/:tagId` returns `customerName`; PATCH response unchanged;
  - item-labels: route dispatch, exact payload and ordering, allowed for all four employee roles;
  - `staff` still denied `GET /customers`, `GET /work-orders` and `GET /work-orders/:id`.
- Web unit tests for Packaging names (replacing the old photo/work-order join tests): direct visit
  with empty stores; tickets and catalog arriving in either order; `Item` for `null` or unresolved
  ids; no LaundryPhotos, full work-order or item-labels request.
- Web unit tests: `orderInfo` fallbacks; Packaging store preview uses ticket labels; `changeType`
  keeps `customerName`.
- Real Vercel preview build, then a live check signed in as a `staff`-role test account:
  Department Tickets cards, ring and scanner-gun notice; Logistics and Packaging bag pages; real
  packaging garment names; garment detail and scan overlay; photo library grouping by item; Gallery
  reassignment picker opens on a saved photo and lists item labels (no move performed). Repeat
  the garment edit as an `intake` account. Use test customer `cbcc555a` (KLX) for any write.
