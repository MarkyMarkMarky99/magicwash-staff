# Implementation brief — Order intake page (from prototype A)

Work alone: do NOT spawn subagents or delegate (ignore any delegate rules in CLAUDE.md). Do not commit.
Repository: C:\MagicwashGemini\webapp-vue, branch `feat/order-intake-page` (already checked out).
Do not touch these uncommitted files: `.user/memory/MEMORY.md`, `docs/plans/*`.

## Goal

Add a NEW full-screen page to the orders feature, built from the approved prototype
`.user/intake-form-design/variant-a.html` (open it and read it), plus an entry in customer detail.
Existing pages (CorporateOrderPage, OrderCreatePage, OrderDetailPage) must behave exactly as now; you
may only read them and reuse their components.

Read first, and follow them: `CLAUDE.md` (index), `docs/architecture/frontend/feature-structure.md`,
`docs/conventions/components.md`, `docs/conventions/naming.md`, `docs/conventions/colors.md`,
`docs/conventions/navigation.md`, `docs/design/patterns/forms.md`,
`docs/features/orders/corporate-order-form.md`, `docs/features/orders/garment-registration.md`.

## Layout rule — the corporate form wins over the prototype

The prototype is the content/behavior spec. Where it differs from the existing corporate form, copy the
corporate form. Known differences to fix this way:
- The close button: use the shared `CloseButton` with `tone="onDark"` exactly as
  `CorporateOrderHeader.vue` does.
- The Due calendar tile: the prototype's tile overflows the card frame. Use the corporate card layout
  (`CorporateOrderHeader.vue` `.cust` / `.tile`: tile is a flex child inside the card, not absolutely
  positioned outside it).
- Header shell, body overlap (`-mt-4 rounded-t-2xl`), `OrderFormSectionHeader`, footer bar and its
  buttons: same markup/classes as `CorporateOrderPage.vue`.
- The Items table: same look as `CorporateCountSheet.vue` (paper, tab, head, total row).
Use Tailwind classes and theme tokens like the existing files; no hard-coded hex colours.

## Route and entry

- Route `/orders/new/intake/:customerId`, name constant `ORDER_INTAKE_CREATE_ROUTE_NAME = 'order-create-intake'`
  in `src/shared/navigation/form-routes.ts` with a builder `orderIntakeCreateRoute(customerId)`, registered in
  `src/features/orders/routes.ts` like the corporate route (lazy, `meta: { parent: 'order-list' }`).
  Exclude the page from KeepAlive in `src/App.vue` like `CorporateOrderPage`.
- Entry: in `src/features/customers/components/OrderList.vue` add a create-menu item
  `{ key: 'intake', label: 'Intake Order' }` for every customer (after 'New Order'); it pushes
  `orderIntakeCreateRoute(customerId)`. Leave the other items unchanged.

## Page content (from prototype A)

New page `src/features/orders/pages/OrderIntakePage.vue`; feature-local components/composables under
`src/features/orders/components/` and `src/features/orders/composables/` named `OrderIntake…` /
`useOrderIntake…`. Page state is local (like the corporate draft).

1. **Header card** (`OrderIntakeHeader.vue`, modeled on `CorporateOrderHeader.vue`): customer name and
   sub; dashed divider; order name; note (one line, ellipsis, `sticky_note_2` icon); bottom line
   "Received **<date>** · <service type badge>" — the badge uses the same pill style as the corporate
   turnaround chip but shows the service type label; NO turnaround/period. Due tile on the right as in
   the corporate card. A small `edit` icon hint. Tapping the card opens the order details overlay.
   Header text: label "New laundry intake", title "New order".
2. **Order details overlay**: a bottom sheet over a scrim (reuse an existing shared sheet/overlay
   component if one fits — check `src/shared/components`; otherwise follow the prototype). Fields:
   customer (read-only with lock icon), order name, note (textarea), service type as 4 chips in a 2×2
   grid — values `WSIR` Wash & Iron (`local_laundry_service`), `IRON` Iron only (`iron`), `DRCL` Dry clean
   (`dry_cleaning`), `WASH` Wash & Fold (`water_drop`) from `contracts/shared/service-type.schema.ts` —,
   received and due dates. Show a warning chip "Due before received" only when due < received; no
   period chip. Cancel discards, Done applies. Use `:value` + `@input` (not `v-model`) on text inputs
   (Thai IME). Defaults: received today, due = received + 2 days (reuse corporate draft date helpers if
   exported), service type `WSIR`, name/note empty.
3. **Items section**: `OrderFormSectionHeader` title "Items", subtitle "No items yet"; action = photo
   preview stack + camera sticker button. Below it the empty Items paper (head ITEM / QTY, empty state
   `checkroom` "No items yet", total `0 pcs`). No add-item control. Under it the info strip
   ("After you save, AI sorts the garments into order items for you to check.").
4. **Camera button**: `StickerFab`-style icon-only button (`photo_camera`, same size override as
   `SlipPhotoControls.vue`). Opens a dropdown menu anchored under it (prototype A styling, theme tokens):
   Garments (`checkroom`, "Scan tag, then photograph"), Document (`description`, "Slip or customer form"),
   Weight (`scale`, "Bag on the scale"), Customer assets (`diamond`, "Items found with the laundry"),
   each with its current count. Outside tap closes it.
   - Garments → open the existing `GarmentRegistrationCamera.vue` in unassigned mode; validate tags with
     `garment-registration.ts` (`validGarmentTag`, duplicate check against this draft). Store
     `{ tag, file, previewUrl }` in the draft. Do not save anything to the server at capture time.
   - Document → existing `DocumentScannerOverlay.vue`.
   - Weight and Customer assets → the same simple camera OrderDetailPage uses for non-document order
     images (find it via `isSimpleCameraOpen` in `OrderDetailPage.vue`); Weight also asks the weight
     the same way OrderDetailPage does. Customer assets = order image type `BELONGING`.
   - Keep files and object-URL previews in the draft; revoke URLs when removed/unmounted (as corporate does).
   - Overlay state should follow `docs/conventions/navigation.md` (route-owned overlays) like the
     corporate slip scanner.
5. **Preview stack**: up to 3 overlapping thumbnails (newest on top, offsets/rotations from the
   prototype, corporate `.thumb` card style) + total-count badge. Tap opens the photos sheet.
6. **Photos sheet**: bottom sheet listing all four categories as stacked sections (sticky section header
   with icon, name, count; 3-column square tiles; garment tiles show the tag label). "No photos yet" for
   empty categories. Tapping a tile opens the shared `PhotoViewer` for that photo with a Remove action.
7. **Footer**: Discard (closes like corporate) and **Save order**.

## Save (temporary, existing APIs only)

The new backend flow does not exist yet. For now Save must do, in order:
1. Create the order with the existing `useOrderStore().create` + `workOrderCreateSchema` (customerId,
   receivedDate, dueDate, serviceType, quantity = number of garments or null when 0, orderName, note,
   createdBy from `currentActor()` as the corporate page does, `items: []`). Status stays `PENDING`.
2. For each garment: upload its file and create the LaundryPhotos row exactly as OrderDetailPage's
   garment registration save does (same service/store functions, `orderItemId: null`, tag as `itemId`).
3. For Document / Weight / Customer assets: upload through `orderImageStore.captureImage` with the
   created order id, the right `imageType`, and the weight for WEIGHT (as corporate/OrderDetailPage do).
4. Failures after the order exists do not undo it; show a notice and a link "Open order <id>" exactly like
   the corporate footer does. Disable Save while saving and after success.

## Docs

- New canonical doc `docs/features/orders/order-intake-form.md`: purpose, route, entry, layout, states,
  capture categories, temporary save behavior (and that RECEIVED/AI wiring comes later). Prose only.
- Add it to the UI patterns list in `CLAUDE.md` next to "Corporate order form".

## Verify before reporting

- `npm run typecheck:web` and `npm run typecheck:api` pass.
- `npx vite build` passes (vue-tsc does not prove templates compile).
- Report the files changed, the commands' results, and anything not done. Do not claim browser checks
  you did not run.
