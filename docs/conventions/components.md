---
last_audited: 2026-08-26
audit_sources:
  - src/shared/components
  - src/shared/layouts
  - src/features/customers/components
  - src/features/appointments/components
---

# Component Conventions

Components should focus on UI.

## Ownership

src/
├── shared/components/              # Generic cross-feature UI
└── features/<feature>/components/  # Feature-specific UI

### Shared Components

- Generic and reusable across unrelated features.
- Must not contain domain-specific business logic.
- Must not depend on `src/features/`, feature stores, or feature services.
- Must not call APIs directly.
- `src/shared/components/` is import-only. Do not add to or modify it outside a dedicated shared
  component refactor; create a feature-local component when an existing shared component does not
  fit.
- List `src/shared/components/` from disk before building a feature-local replacement. Report the
  missing shared capability as a shared gap rather than changing the shared component API.

`AppHeader.vue` is a legacy exception: it reads the appointment store for the global pending count.
Do not add similar feature dependencies to shared components; remove this exception only in a
dedicated shared-component refactor.

`AppHeader.vue` takes an optional `backAction` function. When set, the back button shows and calls it instead of route-parent navigation; full-screen overlays that must not leave the page use it. Without it the back button shows only when the route has a `meta.parent`.
`PickerOverlay.vue` takes `closeButton` (default `true`); pass `false` when the overlay's own header already has a back or close control.

See [Shared QR scanner overlay](./qr-scanner-overlay.md) for the camera-only overlay API.
`BaseBadge.vue` has sizes `sm` (dense list rows and counts) and `lg` (headers, hero statuses, and date chips). Status on list cards is `sm` with `uppercase`; status on detail headers is `lg`, tones neutral, brand, accent, lime (solid lime with dark green text, for statuses on dark brand surfaces), info, warning, success, and danger, and a solid variant for danger only.
`BaseSwipeCard.vue` owns the corner shape of every swipe card: its clip and the moving card inherit the radius the caller puts on the component (for example `rounded-[14px]`), so the card stays rounded while it slides. A 1px surface ring on the moving card hides the panel colour at the rounded corners at rest. Each direct child of a side panel extends its own background 1.5rem toward the card (a `::before` under the card), so a revealed action of exactly the snap width still fills behind the card's rounded corners. Callers set the radius on `BaseSwipeCard` itself and never restyle `.swipe-card`. The moving card cancels native `dragstart`, so a mouse drag that starts on an image or selected text still reaches `mouseup` and releases the card. A caller that takes over the touch, such as a press-and-hold drag, calls the exposed `cancelGesture()` so the release emits neither a tap nor a swipe.
`PhotoCapturePanel.vue` is the shared photo block of a capture sheet: a 200px dashed frame (camera tile, `title`, `hint`) before a photo and a square preview after it, with an `overlay` slot over the preview. It takes `photoUrl` (empty string for none), `uploading`, `title`, `hint`, `alt` and optional `tappable`. Passive by default (the caller's own button takes the photo); with `tappable` the frame and the preview become one button that emits `capture`, and the preview gets a Retake pill and an uploading veil. The wash-queue booking sheet and the Packaging bag sheet use it passively, with a Photo sticker beside a `WeightField` as the only photo action.
`SquareImageCard.vue` is a generic square image card with nullable image, optional text lines, and an optional badge slot.
`DropdownPillTrigger.vue` is the shared pill button with an open-state chevron for `BaseDropdown`'s trigger slot; it takes `label`, optional `ariaLabel` (falls back to `label`), and the trigger slot values `open`, `setTrigger`, `toggle`, `triggerAttrs`.
`BottomNavBar.vue` is the shared bottom navigation bar: a brand-green bar with rounded top corners, equal-width icon-over-label buttons, and a safe-area bottom inset. It takes `items` (`{ key, label, icon }[]`, Material Symbols names), `activeKey`, and `ariaLabel`, and emits `select(key)`; the active item gets a filled icon and `aria-current="page"`. It overlaps the content above it by 24px (`-mt-6`) so that content shows behind its rounded corners; the scroll area above needs at least that much bottom padding. It does not navigate: place it as the last child of `AppLayout`'s column, and the caller owns the route change. The active item sits on a lime pill.
`NavSidebar.vue` is the route-owned navigation drawer behind the app shell. `App.vue` renders it and
slides the shell to reveal it; tapping or dragging the shifted shell left closes it. `AppHeader.vue`
opens it through `use-nav-drawer.ts`. It shows the staff-management entry to every signed-in staff member when the injected
`staffSignedInKey` (`src/shared/staff-session.ts`) is true.
`CompletionRing.vue` is the shared 164px completion ring: a progress arc with a "Completed" caption on the top arc, "{completed} of {total}" on the bottom arc, a centre `label`, and the percentage riding the arc head. It takes `percentage`, `completed`, `total`, `label`, and `tone` (`onLight` by default, or `onDark` for the dark report pages). Job-ticket order cards and the order report use it.
`DateTabs.vue` is the shared month day strip. A month label sits between previous and next arrows above a horizontally scrolling row of weekday and day buttons. Today is underlined when it is unselected. The strip immediately centers the selected day when it opens or reactivates and smoothly scrolls to new selections. Near the start or end of the month, the strip stops at its scroll limit. It takes `year`, `month` (0-based) and `selectedDate` (`YYYY-MM-DD`) and emits `dateSelect(date)`, `prevMonth` and `nextMonth`. The caller owns the month change. Place it in a `bg-primary text-on-primary` wrapper. The appointment schedule, the order list and the staff ranking use it.
`ListContainer.vue`'s search row stays open until its magnifier is pressed again, unless the caller sets `closeSearchOnOutsideClick`: then a pointer press outside the row and the magnifier closes it, except inside a `BaseDropdown` panel (teleported to body). Leave it off where a `search-actions` button opens a panel in the list body, as price list, invoices and customer packages do. The order list turns it on. An optional `refresh` function enables the shared pull-to-refresh on main list pages. `forceOpen` shows a collapsed body without changing its collapsed state, `pullLocked` suspends pull-to-refresh, and the exposed `expand()` opens the section; the appointment schedule uses them while a card is dragged.
`CloseButton.vue` is the shared 40px round icon button for page and overlay exits and navigation. It accepts an `icon` (Material Symbols name, default `close`), `label` (default `Close`), and `tone` (`onLight` by default, or `onDark`). Keyboard focus uses a lime ring on light surfaces and a lime icon on dark surfaces. Callers own its position and text colour.
`StickerFab.vue` is the shared floating action button (`size`: `md` 72px default, `sm` 46px inline or header action, `field` 47px action beside a `WeightField`; never override height, width or radius with classes): a lime squircle tilted -7°, with an offset shadow, a glyph from the default slot above a short `label`. It also takes `ariaLabel`, `disabled`, `saving`, and `savingLabel` (default `Saving…`) and `done`; while saving it turns green, swaps the glyph for a spinner, and ignores clicks. `done` (a photo has been taken) turns it dark primary with a lime glyph and a white label unless it is disabled. It emits `click`. Callers own its position. The order-detail Approve action and the department-page Scan action use it.

`UploadStateOverlay.vue` is the dimmed overlay for a photo tile whose file is uploading or failed: a spinner while `status` is `uploading`, an error glyph when `failed`, nothing otherwise. It takes `status` (`GarmentUploadStatus` from `useGarmentPhotoUploads`) and fills its `relative` parent. The Intake photo sheets and the garment detail photo preview use it.

`ThumbStatusBubble.vue` is the 24px status bubble at the top-right corner of a 56px photo tile (the tile's wrapper is `relative`). Its `state` prop is `done` (lime with a check), `current` (dark primary with a lime sync icon) or `pending` (dashed empty circle). The wash-queue row uses it.
`PhotoViewer.vue` is the shared full-screen photo viewer built on PhotoSwipe: swipe between photos, pinch or double-tap to zoom, swipe down to close, a `3 / 12` counter, a `CloseButton`, and a thumbnail strip when there is more than one photo. It takes `images` (`{ id, src, alt }[]`) and `activeId`, and emits `change(id)` and `close`; it opens whenever `activeId` matches an image. It mounts in `#overlay-root` and sizes PhotoSwipe to that element, so it stays inside the app column like every other overlay. It knows nothing about orders. The caller owns the open state in the URL: `push` a query key to open, `replace` it on `change`, and on `close` go back if it pushed (otherwise remove the key), so Back closes the viewer instead of stepping through photos. Image sizes are read from the loaded files, so no size data is needed. Order detail uses `?photo=<orderImageId>`, a query on the same route, so the page's `orderId` watcher never clears its stores while the viewer is open.
`WeightPrompt.vue` is the shared weight prompt: a `ConfirmOverlay` with one kg field (`type=number`, `inputmode=decimal`, min 0.1, max `MAX_ORDER_IMAGE_WEIGHT_KG` (200) from `shared/utils/item-quantity.ts`, step 0.1, one decimal, required). It takes `open` and optional `title`, `description`, `confirmLabel` (default `Continue`) and `inputId`, and emits `submit(weight)` with the validated number (parsed by `parseWeightKg`) and `close`. It knows nothing about what is weighed; the caller owns the open state, normally route-owned, and opens the camera after `submit`. Order Detail's WEIGHT photo and the wash queue use it.
`FormToggleInput.vue` is a card for an optional text field: an optional `icon` slot, a label with an optional `description`, and a `FormSwitch` on the right. It takes `id`, `label`, `inputLabel` (the field's accessible name), a string `modelValue`, and optional `description`, `placeholder`, `type`, `inputmode`, `autocomplete`. By default it starts on when `modelValue` is not empty. Callers may bind optional `v-model:enabled` to control and observe whether the field is open independently of its text value; this allows an enabled optional field to remain blank. Switching on slides the label out and the field in on the same row, then focuses the field; switching off slides the label back and emits `''`, so a hidden field never carries a value.

`FormPageHeader.vue` is the shared dark-green form page header: a decorative ring and dot, an eyebrow, an `h1` title and a `CloseButton tone="onDark"`. It takes `eyebrow` and `title`, emits `close`, and renders its default slot under the title row (the order intake, corporate order and garment register forms put a `CustomerTabCard` there). The optional `leading` slot puts a control at the top-left of the title row, mirroring the close button; when it is used the title block gets side margins. Pages that pass nothing render as before.
`CustomerTabCard.vue` is the white customer box with a lime tab, used inside `FormPageHeader`. It takes `customerName`, `customerSub`, `loading` (two skeleton lines), `problem` (error line) and optional `invalid` (adds `cust--bad` for feature CSS) and `tabLabel` (default `Customer`). Slots: `name-aside` (right of the customer block, e.g. an edit icon), the default slot (under the customer block) and `aside` (last child of the box, e.g. the Due tile). Attributes such as `role`, `aria-label` and click handlers land on the box itself. Feature CSS for slotted content stays in the feature.
`SectionHeader.vue` is the shared lime-bar section header: a 4px lime bar, a 20px extrabold title and a 10px uppercase subtitle. It takes `title`, `subtitle` and optional `level` (`h2` default, or `h3`) for the title tag. The `action` slot sits at the right edge, vertically centred, and reserves space beside the text. Margins come from the component (`mt-1.5 mb-2.5`); a call site overrides them with a class such as `!mb-6 !mt-7`.

`PaperCard.vue` is the shared paper card: a white box with a 2px primary border, uneven rounded corners, a hard offset shadow and a tilted primary tab on its top edge. It takes `tab` (the tab label), optional `as` (`div` default, or `fieldset`) and `tone` (`brand` default, or `warning` for an amber tab; the agent proposal cards use it through `AgentCardFrame`); the default slot holds the contents, and attributes such as `disabled` and `aria-busy` land on the root. The order Items paper, the corporate count sheet and the garment register paper use it; each keeps its own head, rows and total CSS.

`InlineNotice.vue` is the shared inline notice: a rounded tinted strip for a save or error message. It takes `tone` (`success`, `warning`, `error` or `info`), optional `size` (`md` default, or `sm`), `icon` (a Material Symbols name, shown at `md`) and `dismissible` (adds a close button that emits `dismiss`); the default slot holds the message. `error` renders with `role="alert"`, the other tones with `role="status"`. `md` is the roomy error alert; `sm` is the compact save notice with a semibold message. Margins stay on the call site as classes. The three order/garment save notices and the invoice-payment and appointment error alerts use it.

`PullToRefresh.vue` is the shared pull-to-refresh scroll region, a drop-in for `ScrollRegion` on pages that opt in by passing `refresh: () => Promise<void>`; every other attribute (`as`, `class`, ...) is forwarded to the inner `ScrollRegion`. Dragging the body down while it is scrolled to the top (touch, or the mouse for desktop testing) moves the body down at half the drag distance, up to 96px, while the app header stays put; the gap shows `bg-primary` with a lime refresh icon that turns with the pull and the body's top corners round. Releasing at 64px or more calls `refresh`, holds the body at 56px with a spinner until the promise settles, then closes in 250ms; releasing earlier springs back without calling it. It reacts only to a mostly vertical downward drag, calls `preventDefault` only while pulling, ignores a new pull during a refresh, and drops the animation under `prefers-reduced-motion`. The caller invalidates and reloads inside `refresh`; the component and its `use-pull-to-refresh` composable know nothing about data. The gesture maths is in `src/shared/utils/pull-to-refresh.ts`. The Orders report page uses it. With `inline` it wraps non-scrolling content instead of the scroll region, reading the scroll position from the nearest scrolling ancestor; ListContainer uses it so the gap opens under its header.

`AssignmentCard.vue` is the shared assignment `<li>` card of the personal assistants: a big due day and month column, an optional assignee line with Overdue, status and failed-delivery badges, the detail (two lines), `BY <creator>` (an agent creator shows its catalog name from `src/shared/utils/agent-display-names.ts`) and `Order <id> · due …`. It takes `assignment` (`TeamAgentAssignment`), `showAssignee` (default `true`; the staff profile passes `false`) and `tappable` (makes the card one button that emits `select`); the `action` slot adds a trailing 56px column. The optional `photos` slot renders under the card, outside the tappable button. Display helpers are in `src/shared/utils/assignment-display.ts`. The staff profile uses it; the Tasks page has its own row.

`AssignmentPhotos.vue` is the shared thumbnail strip of assignment photos: 64 px tiles grouped under Brief and Proof labels, nothing rendered for an empty `photos` list. It takes `photos` (`{ id, stage, caption }[]`) and `resolveUrls(ids, force?)`; the caller passes the data-layer resolver, so the component makes no API call. It fetches the URLs for all its photos in one call when rendered, renews them when a tap finds one expired or an image fails to load, and opens the shared `PhotoViewer` route-owned as `?assignmentPhoto=<photoId>` (`use-query-photo-route`). The Tasks page detail sheet, the staff profile and the system chat events use it.

### Report components (`src/shared/components/reports/`)

The dark report pages (Orders report, Staff profile) are built from these; they carry the `bg-on-surface` page look (`on-primary` text, `border-on-primary/10 bg-on-primary/5` cards) and know nothing about orders or staff. Callers pass labels, values and units; the `sectionLabel` / `groupLabel` props are the region's accessible name. Types are in `report-types.ts`; shared formatting maths (`shiftDate`, `percentOf`, `changePercent`, `barHeights`, `formatCount`, date labels) is in `src/shared/utils/report-format.ts`.

- `ReportHeading.vue`: title and subtitle with `leading`, default (under the subtitle) and `action` slots.
- `ReportPeriodHeader.vue`: `variant="range"` (uppercase caption between arrows) or `navigator` (boxed month switcher); emits `step(-1 | 1)`; `navigable=false` shows the caption alone.
- `ReportTotal.vue`: the big total, unit, change badge (hidden when `null`) and comparison line.
- `ReportFocusLabel.vue`: the lime label naming the selected day.
- `ReportCompletion.vue`: `CompletionRing` (`ring`) beside up to three stat cards (`stats`, tones `warning`, `info`, `lime`) and a `note` line.
- `ReportDayPicker.vue`: seven tappable day columns (`days` of `{ date, value }`, `selected`, `today`, `unit` for the accessible name); emits `select(date)`.
- `ReportBarChart.vue`: titled bar chart (`bars` of `{ key, label, value, highlight }`).
- `ReportCard.vue`: the card shell with a title, optional right-hand `hint` and a slot; `ReportBreakdownCard.vue` is a `ReportCard` of label/value rows with a lime share bar; `ReportEmptyCard.vue` is the card-shaped empty message.
- `ReportPeriodToggle.vue`: the floating two-option pill pinned to the bottom of the page; emits `select(key)`.
- `ReportMessage.vue`: the loading line or the error alert with Retry (`retry`).

`CompletionRing.vue` also takes optional `caption` (default `Completed`) and `countText` (default `{completed} of {total}`) for the arc texts.

### Feature Components

- May understand the owning feature's domain.
- Keep feature-specific components inside their feature.

## Rules

- Keep components focused on UI and interaction.
- Prefer props for input and emits for actions.
- Keep API calls, shared state, and business workflows outside components.
- Local UI state may remain inside the component.
- Do not move a component to `shared/` merely because it is reused within one feature.
- Move to `shared/` only when genuinely reusable across multiple features.
- Prefer existing shared components as-is; if one does not fit, create a feature-local component rather than changing the shared API casually.
