# Step 0 verification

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
