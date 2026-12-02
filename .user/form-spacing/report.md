# Form spacing implementation report

Branch: `refactor/form-field-spacing`. Solo implementation; no delegation, commits, or changes outside the workspace.

## Step 0

The initial source check was recorded before source edits. Its switch-gap arithmetic was later corrected by a browser cascade check; the correction is explicit below.

Recorded before implementation. Line references describe the original source.

| Claim | Result | Evidence (path:line) |
|---|---|---|
| FormTextarea root has 16px bottom padding | CONFIRMED | src/shared/components/FormTextarea.vue:16 |
| FormToggleInput root has 10px bottom margin and a nested section reset | CONFIRMED | src/shared/components/FormToggleInput.vue:71,101-103 |
| FormSwitch root has 19px bottom padding and 18px bottom margin | CONFIRMED | src/shared/components/FormSwitch.vue:42-43 |
| FormInput, FormOptionGrid, FormPicker and WeightField roots have no outer spacing | CONFIRMED | src/shared/components/FormInput.vue:25; src/shared/components/FormOptionGrid.vue:52-56; src/shared/components/FormPicker.vue:192; src/shared/components/WeightField.vue:21 |
| CustomerForm uses deep child margins, textarea padding cancellation and negative phone-error margin | CONFIRMED | src/features/customers/components/CustomerForm.vue:104-108 |
| OrderCreatePage truncation and date errors use -mt-3 | CONFIRMED | src/features/orders/pages/OrderCreatePage.vue:194 |
| CustomerPackageCreatePage truncation notice uses -mt-2 | CONFIRMED | src/features/customer-packages/pages/CustomerPackageCreatePage.vue:240 |
| Price-list pages use field 15px margins, grid 13px gaps (28px between rows), item-name 23px and section margins | CONFIRMED | src/features/price-list/pages/PriceListFormPage.vue:299-341; src/features/price-list/pages/PriceListItemCreatePage.vue:82-100 (item-name is only on PriceListFormPage) |
| Textarea plus sibling gaps are 32-36px | CONFIRMED | src/features/customer-packages/pages/CustomerPackageCreatePage.vue:226,261-262; src/features/customers/components/OrderPackageUsageOverlay.vue:64,87-88; src/features/issue-reports/pages/IssueReportFormPage.vue:74-78; src/features/packages/pages/PackageFormPage.vue:70,76-78; src/shared/components/FormTextarea.vue:16 (16px padding plus 16px/20px container spacing) |
| PackageFormPage switch gives 34px | REFUTED | src/features/packages/pages/PackageFormPage.vue:70,77-78; src/shared/components/FormSwitch.vue:43. Browser fixture with built Tailwind 4 CSS measured 18px, not 34px: logical container margin and physical component margin overlap. Root spacing removal remains independently required by Step 1. |
| Extra: price-list picker has negative list margin and separate picker spacing | CONFIRMED | src/features/price-list/pages/PriceListFormPage.vue:309-311 |
| Extra: item photo description has negative margin; photo section and status/error paragraphs have margins | CONFIRMED | src/features/price-list/pages/PriceListItemCreatePage.vue:82-83,99-100 |
| Extra: transaction credits, usage credits, order quantity and print-count messages use independent spacing | CONFIRMED | src/features/customer-packages/components/CustomerPackageTransactionForm.vue:156-171; src/features/customers/components/OrderPackageUsageOverlay.vue:76-85; src/features/orders/pages/OrderCreatePage.vue:194; src/features/orders/components/OrderTagPrintConfirmDialog.vue:70-95 |
| Extra: payment errors sit outside the field stack with mb-6 | CONFIRMED | src/features/invoices/pages/InvoicePaymentFormPage.vue:256; src/features/invoices/pages/InvoicePaymentReviewPage.vue:208 |

Audit correction: the initial source-only check incorrectly added the switch and space-y margins. The subsequent browser cascade check above corrects that result. No implementation decision relies on a 34px switch gap.

## Per-file changes

| File | Removed / added spacing |
|---|---|
| `docs/design/patterns/forms.md` | Added Vertical spacing: root ownership; 16px field/mixed stacks and grids; 24px section stacks; 6px field-message wrappers; no negative/per-field/deep child spacing. |
| `src/features/appointments/components/AppointmentForm.vue` | Changed field stack gap from 20px to gap-4; preserved surrounding padding. |
| `src/features/customer-packages/components/CustomerPackageTransactionForm.vue` | Replaced space-y stacks with gap-4, grouped credits/control helper with gap-1.5, removed helper margin and redundant label wrapper spacing; normalized notes divider spacing to 16px. |
| `src/features/customer-packages/pages/CustomerPackageCreatePage.vue` | Replaced space-y stacks with gap-4; removed negative truncation margin; changed date grid to gap-4; added result-card and invoice-field containers; removed result paragraph margin. |
| `src/features/customers/components/CustomerForm.vue` | Added gap-4 field stack and gap-1.5 phone/error wrapper; removed deep child margins, textarea padding cancellation, negative error margin and fieldset bottom margin; preserved page padding. |
| `src/features/customers/components/OrderPackageUsageOverlay.vue` | Replaced space-y-5 with gap-4; grouped picker messages and credits helper with gap-1.5; removed message margins. |
| `src/features/invoices/components/InvoiceDatePanel.vue` | Changed multi-column filter grid gap from 12px to 16px. |
| `src/features/invoices/pages/InvoiceCreatePage.vue` | Replaced space-y form/result/billing stacks with gap-4; removed extra billing paragraph margin; changed date grid to gap-4. Preserved page and card padding. |
| `src/features/invoices/pages/InvoicePaymentFormPage.vue` | Replaced field/proof space-y stacks with gap-4; placed standalone error in a common gap-4 container, replacing mb-6; moved existing bottom body padding to that container. |
| `src/features/invoices/pages/InvoicePaymentReviewPage.vue` | Replaced space-y field stack with gap-4; placed standalone error in a common gap-4 container, replacing mb-6; moved existing bottom body padding to that container. |
| `src/features/issue-reports/pages/IssueReportDetailPage.vue` | Changed only status/action-error section from space-y-3 to gap-4. |
| `src/features/issue-reports/pages/IssueReportFormPage.vue` | Changed form stack to gap-4 and screenshot field/error/action group to gap-1.5. |
| `src/features/orders/components/CorporateAddItemDialog.vue` | Changed space-y-4 to a flex column with gap-4; preserved card padding and decorative positioning. |
| `src/features/orders/components/OrderItemForm.vue` | Changed form and item-summary stacks to gap-4; removed child margins; grouped quantity and its error with gap-1.5; preserved the Change item button alignment with self-start. |
| `src/features/orders/components/OrderTagPrintConfirmDialog.vue` | Grouped count and its helper/error paragraphs with gap-1.5 instead of space-y-3. |
| `src/features/orders/pages/OrderCreatePage.vue` | Changed mixed form stack and date grid to gap-4; removed negative truncation/date-error margins; grouped date row/error and quantity/error with gap-1.5; replaced quantity-heading margin with a gap-4 section. |
| `src/features/packages/pages/PackageFormPage.vue` | Changed space-y-4 to gap-4; shared textarea/switch spacing removal eliminates double spacing. |
| `src/features/price-list/pages/PriceListFormPage.vue` | Restructured named sections into gap-6, fields/custom rows/notices into gap-4, and multi-column rows into grid gap-4. Deleted field/grid-2/item-name, mode-panel, date-row and explicit section margin rules; preserved min-width declarations as classes. Removed negative picker/switch margins and sibling-spacing padding. Kept box padding, controls and responsive column behavior; normalized custom label/control spacing to 6px. |
| `src/features/price-list/pages/PriceListItemCreatePage.vue` | Added gap-6 photo/details section stack and gap-4 field/notice stacks; used grid gap-4. Deleted field/grid-2 and photo/status/error margins, including negative photo-description margin; retained min-width via classes. Kept fieldset accessible name with aria-labelledby so heading participates in the normal stack; preserved retry button alignment. |
| `src/features/staff/pages/StaffFormPage.vue` | Changed space-y-4 to gap-4, including conditional edit fields; shared textarea/switch roots no longer add spacing. |
| `src/shared/components/FormSwitch.vue` | Removed 19px root bottom padding and 18px root bottom margin; retained internal layout and border. |
| `src/shared/components/FormTextarea.vue` | Removed root pb-4; retained label/control spacing and textarea box padding. |
| `src/shared/components/FormToggleInput.vue` | Removed 10px root bottom margin and the section margin reset (it only cancelled outer spacing). Removed redundant nested switch padding/margin resets. Preserved visible card padding, internal input padding reset, switch border override and other control styling. |

## Gates

| Command/check | Result |
|---|---|
| `npm run typecheck:web` | PASS, exit 0 (final markup) |
| `npm run typecheck:api` | PASS, exit 0 |
| `npx vite build` | PASS, exit 0 (final markup) |
| `npm run check:cross-feature-imports` | PASS, exit 0 |
| `git diff --check` | PASS, exit 0 |
| Test search: `rg -n --hidden "pb-4|space-y|margin-bottom|FormTextarea|FormSwitch|FormToggleInput" tests/` | No matching assertions among 300 test files; no existing dry test needed running/updating |
| Headless Chromium CSS fixture at 375px and 1024px | PASS; output below |
| Source review | All 22 changed Vue script blocks unchanged; existing LF/CRLF styles preserved, no mixed endings |

### npm run typecheck:web

```text
> webapp-vue@0.0.0 typecheck:web
> vue-tsc -p tsconfig.web.json --noEmit
```

### npm run typecheck:api

```text
> webapp-vue@0.0.0 typecheck:api
> tsc -p api/tsconfig.json --noEmit
```

### npx vite build

```text
dist/assets/OrderDetailPage-Cqqk6n9z.js                   52.07 kB │ gzip:  16.44 kB
dist/assets/WashQueuePage-Sh0510qo.js                     54.69 kB │ gzip:  16.89 kB
dist/assets/scanic-DeqEDKFQ.js                            88.08 kB │ gzip:  37.06 kB
dist/assets/CloseButton-BXQdGT0y.js                       92.36 kB │ gzip:  35.74 kB
dist/assets/index-enPpAYrd.js                            141.76 kB │ gzip:  43.60 kB
dist/assets/api-client-DY8K3vSg.js                       197.84 kB │ gzip:  55.95 kB

✓ built in 2.24s
```

### npm run check:cross-feature-imports

```text
> webapp-vue@0.0.0 check:cross-feature-imports
> node scripts/check-cross-feature-imports.mjs
```

### Browser spacing fixture

```text
PASS 375px: field/grid gaps 16px; section gap 24px; label/helper gaps 6px; roots clear; toggle box padding preserved.
PASS 1024px: field/grid gaps 16px; section gap 24px; label/helper gaps 6px; roots clear; toggle box padding preserved.
```

## Scope and remaining work

All 19 named consumer files were updated. A repository-wide search of FormTextarea, FormToggleInput and FormSwitch imports/usages found no additional consumers beyond these files and the internal FormSwitch inside FormToggleInput. Every affected consumer has a field/section container gap; the internal toggle row retains its existing control layout.

No implementation work is blocked. The claimed 34px switch gap was refuted (18px measured); its confirmed root padding/margin was still removed under Step 1. FormToggleInput box padding and internal deep selectors for control appearance remain because they style the visible box, not sibling spacing. Card/list text spacing and decorative offsets inside visible custom controls remain; no negative field/section margins remain in the changed form containers.

`docs/conventions/components.md` contains no field-spacing guidance, so it needed no change. FormOverlay and outer page-wrapper padding were preserved. Existing tests were not edited.

The browser check validates computed spacing using the production CSS and shared component styles in isolated fixtures; full authenticated form workflows were not exercised.
