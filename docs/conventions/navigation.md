---
last_audited: 2026-09-07
audit_sources:
  - src/router/index.js
  - src/App.vue
  - src/features/customers/composables/useOrderSheetRoute.ts
  - src/features/gallery/routes.ts
  - src/features/gallery/pages/OrderGalleryPage.vue
---

# Navigation Conventions

## Routes

Feature routes are flat. Do not introduce nested `children` routes.

Declare the API requirement of a protected page in `meta.permission` as `{ method, path }`, with
a path relative to `/api`. Named segments such as `:orderId` resolve from the route parameters.
The router and navigation drawer share this check. Use `meta.departmentScoped` for department
work and its order-bags routes. The guard also checks the signed-in Staff member's department
membership against the route parameter, and admins can open all departments.

## Routed forms

Other features open a form with `router.push` and a shared route-location builder from
`src/shared/navigation/form-routes.ts`. The route query carries the ids needed to load context;
hosts do not import another feature's page, component, composable, or store. The form page loads
and validates its own context through `src/data/`.

Cancel and close controls use `useCloseRoute(fallback)`. When Vue Router's
`window.history.state.back` is present, close calls `router.back()` to restore the exact host URL
and scroll position. A fresh deep link has no back entry, so close uses `router.replace(fallback)`.
Successful saves do not call the shared close helper: each feature explicitly owns its post-save
destination and refresh policy.

Hosts must use `push`, not `replace`, when opening a form so the host remains the form's history
origin.

## Route-owned overlays

A shared overlay must never call `history.pushState`, `history.back()`, `history.forward()`, or
listen for `popstate`.

An overlay that must close through browser or Android Back is route-owned. The default convention
for new route-owned overlays is a query parameter; `CameraOverlay` is the established exception,
using a path plus route metadata. The navigation drawer uses `?menu=1`; the app-level garment scan
uses `?scannedGarment=<tagId>`, with a second scan replacing the open garment. Its nested photo and
picker state uses the existing `garmentDetail` query. The agent chat photo viewers use
`?billingPhoto=<eventId>~<index>` and `?cardPhoto=<eventId>~<index>`; assignment photos use `?assignmentPhoto=<photoId>`. The Tasks page sheets use `?task=<id>`, `?done=<id>`, `?new=1` and a `?shoot=brief|proof` camera on top of them (see [Tasks page](../features/agents/tasks-page.md)). Other overlays use local state.

The `ownsWorkScan: true` route meta flag disables the app-level garment scanner on
`order-create-intake`, `laundry-item-register`, `department-work`, `packaging-order-bags`, `logistics-order-bags`, and `stock-take-count`.
The global listener also stays off on public routes and for signed-out accounts.

Derive route-owned open state from the route. Close with `router.back()` only for an entry pushed by
the current page; on a deep link or refresh, remove the route-owned state with `router.replace`.
Navigation away from an open route-owned overlay also uses `router.replace`. The drawer lives
behind the app column in `App.vue`; opening pushes `?menu=1`, tapping or dragging the shifted
shell left closes it, Back closes it, and menu links replace that entry with their destination.

Filter query state is replace-only; it is not an overlay-dismiss pattern.

## Overlay width

Overlays `Teleport` to `body`, so they sit outside the app shell in `src/App.vue` and inherit none
of its width. The app column is defined once, as `.app-column` in `src/style.css`: full-bleed below
`sm`, `var(--container-app)` centred at `sm` and up.

Any teleported panel that should read as part of the app carries `app-column`. Never restate the
number or the breakpoint at the call site — restating it once already shipped a form overlay capped
at 390px on 430px phones while the page behind it was full width. `BaseOverlayFrame` applies
`app-column` to its panel, so an overlay built on it is correct by default.

Full-bleed overlays are the deliberate exception: `CameraOverlay` and `DocumentScannerOverlay` are
`fixed inset-0` and own their own chrome, including safe-area insets.

## Verification

For a navigation or overlay change, verify the affected flow both from in-app navigation and after
a refresh on its deep link. Check that browser Back closes a route-owned overlay without skipping
the underlying page, and that filter query state does not gain an unwanted Back entry. Include the
customer order sheet, gallery camera, invoice flow, and appointment flow when the change affects
them.

## References

- `src/features/customers/composables/useOrderSheetRoute.ts` — query-parameter overlay template
- `src/features/gallery/routes.ts` — CameraOverlay path/route-metadata exception
- `src/style.css` — `--container-app` and `.app-column`, the single definition of the app width
- `tests/e2e/app-column-width.spec.ts` — regression cover at 430px and 1280px
