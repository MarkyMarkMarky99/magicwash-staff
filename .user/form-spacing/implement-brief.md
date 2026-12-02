SOLO TASK: do not spawn subagents, do not delegate, do not use explore/delegate skills; ignore CLAUDE.md delegation rules. Do not commit. Do not edit anything under G:\My Drive. Keep each file's existing line endings; never rewrite a whole file. Change spacing only: no colour, size, font, radius, copy, or behaviour changes.

# Uniform vertical spacing for form fields (branch refactor/form-field-spacing)

## Decided rule (owner-approved)
1. A shared field component's ROOT has no outer margin and no outer padding. Spacing between a label and its control (6px) stays inside the component.
2. Spacing between siblings belongs to the container only: `flex flex-col gap-4` (16px) for a stack of fields and the non-field items mixed into it (notices, headings, helper/error paragraphs that are not tied to one field, custom rows).
3. A stack of sections (a block with its own heading that groups fields) uses `flex flex-col gap-6` (24px); fields inside a section follow rule 2.
4. A message tied to one field (error/helper) sits with that field in a wrapper `flex flex-col gap-1.5` (6px). No negative margins anywhere.
5. Multi-column rows use `grid gap-4` (16px on both axes).
6. No `:deep(<tag>)` or `:deep(.child-class)` selectors to space children; no per-field margin classes such as `.field { margin-bottom }`.

## Step 0 — verify the explorer findings BEFORE editing
Check each claim below against the code. For each, write CONFIRMED or REFUTED with path:line to `.user/form-spacing/verification.md`. Do not act on a refuted claim. Add any extra spacing source you find that the list missed.
- FormTextarea root `<section class="pb-4">` (16px bottom padding).
- FormToggleInput root has `margin-bottom:10px`, and a `:deep(section)` rule resetting the nested FormInput.
- FormSwitch root has 19px bottom padding and 18px bottom margin.
- FormInput, FormOptionGrid, FormPicker, WeightField roots have no outer spacing.
- CustomerForm.vue spaces children with `:deep(section)` / `:deep(.form-option-grid)` margin-bottom 15px, cancels FormTextarea padding via `:deep(section.pb-4)`, and pulls the phone error up with `margin:-8px 0 15px`.
- OrderCreatePage.vue uses `-mt-3` on truncation/date-error paragraphs.
- CustomerPackageCreatePage.vue has a truncation notice with `-mt-2`.
- PriceListFormPage.vue and PriceListItemCreatePage.vue space fields with `.field{margin-bottom:15px}`, `.grid-2` gap 13px (28px between grid rows), `.item-name` 23px, and other explicit section margins.
- Textarea-followed-by-sibling gaps of 32-36px in CustomerPackageCreatePage, OrderPackageUsageOverlay, IssueReportFormPage, PackageFormPage; FormSwitch in PackageFormPage gives 34px.

## Step 1 — shared components (src/shared/components)
Remove root outer spacing from FormTextarea, FormToggleInput, FormSwitch (keep their internal paddings/gaps that are inside the visible box). Remove FormToggleInput's `:deep(section)` reset only if it existed solely to cancel outer spacing; if it resets something internal, keep it and say why. Grep every consumer of these three components (not only the list below) and make sure each still has a container gap after the change.

## Step 2 — consumers
Apply the rule to every form container in: AppointmentForm.vue, CustomerPackageTransactionForm.vue, CustomerPackageCreatePage.vue, CustomerForm.vue, OrderPackageUsageOverlay.vue, InvoiceDatePanel.vue, InvoiceCreatePage.vue, InvoicePaymentFormPage.vue, InvoicePaymentReviewPage.vue, IssueReportDetailPage.vue (its status section), IssueReportFormPage.vue, CorporateAddItemDialog.vue, OrderItemForm.vue, OrderTagPrintConfirmDialog.vue, OrderCreatePage.vue, PackageFormPage.vue, StaffFormPage.vue, PriceListFormPage.vue, PriceListItemCreatePage.vue, plus any other consumer found in Step 1. Replace `space-y-*`, per-child margins, negative margins and `:deep` spacing with the rule's containers. For the two price-list pages, restructure their markup into the rule's field/section stacks and delete the `.field`/`.grid-2`/`.item-name` margin rules (keep any non-spacing declarations). Do not change outer overlay/page padding (FormOverlay body, page wrappers).

## Step 3 — docs
Add a "Vertical spacing" section to docs/design/patterns/forms.md stating the rule above (prose, no code samples beyond class names). Update docs/conventions/components.md if it describes field component spacing.

## Step 4 — gates
Run `npm run typecheck:web`, `npm run typecheck:api`, `npx vite build`, and any dry test that asserts the classes/CSS you changed (grep tests/ for `pb-4`, `space-y`, `margin-bottom`, the component names). Update a test only if it asserts the old spacing; never weaken an unrelated assertion.

## Report
1. Step 0 table (claim, CONFIRMED/REFUTED, path:line).
2. Per file: what spacing was removed/added.
3. Gate results with output tails.
4. Anything you could not apply and why.
