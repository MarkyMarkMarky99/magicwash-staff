Review follow-up on the form spacing work. Same rules as the original brief (solo, no subagents, no commit, no whole-file rewrites, spacing only). Fix exactly these; touch nothing else.

## 1. Scope: the rule applies to FIELD stacks only
The rule is about spacing between form fields (and items mixed into a field stack). It does NOT apply inside display/text blocks: result cards, summary cards, billing panels, headers, bullet lists, a heading+caption pair, or a field's own internal content (e.g. a proof preview's image + buttons). Restore their ORIGINAL spacing exactly (git show HEAD:<file>):
- InvoiceCreatePage.vue: the result `<section>`s (`space-y-3`), the validation `<ul>` (`space-y-1.5`), the form `<header>` (`space-y-1`), the Billing section (`space-y-1` and the Order line's `mt-1`). The form element itself keeps `flex flex-col gap-4`; the two-date row keeps `grid grid-cols-2 gap-4`.
- CustomerPackageCreatePage.vue: the five result `<section>` cards back to original (no added flex/gap; restore the `mt-2` on the created card's paragraph).
- OrderItemForm.vue: the selected-item summary card back to original internals (`mt-1` on the name, `mt-3` on Change item, no added flex/gap inside the card). Keep the fieldset stack and the quantity field+error wrapper.
- InvoicePaymentFormPage.vue: the proof preview block back to `space-y-2`.
- IssueReportFormPage.vue: the screenshot preview block back to `space-y-2`.
- PriceListFormPage.vue: `.price-title` heading + caption is a pair: remove the added `flex flex-col gap-4` and restore `.price-title { margin-bottom:17px }`-equivalent spacing by making `.price-panel` children spacing come from the panel stack only, and restore the caption's `margin-top:5px`. (Net: title→caption 5px; caption block→price grid 16px via the panel's gap-4.)
- PriceListItemCreatePage.vue: heading + description is a pair: wrap `#photo-heading` and `#photo-description` together in a block with 4px between them (`flex flex-col gap-1`); the photo-section stack then spaces that pair and the photo card with gap-4.

## 2. FormSwitch internal padding
FormSwitch's `padding-bottom:19px` sits above its own `border-bottom` divider, so it is INSIDE the visible box. Restore `padding:0 0 19px` in src/shared/components/FormSwitch.vue; keep `margin-bottom` removed. Restore the `padding:0; margin:0;` reset in FormToggleInput.vue's `:deep(.form-switch)` rule (it cancels that internal padding for the embedded switch).

## 3. Price-list full-bleed band
`.switches` in PriceListFormPage.vue used `margin:0 -20px` (and `-16px` in the 350px media query) to bleed the grey band to the overlay edges. That is horizontal layout, not vertical field spacing: restore the horizontal negative margins exactly as before; keep the vertical margin removed.

## 4. Docs
In docs/design/patterns/forms.md, add one sentence: the rule covers spacing between fields; display blocks (cards, panels, lists, heading+caption pairs) keep their own internal spacing.

Rerun typecheck:web, typecheck:api, npx vite build, and the dry tests you ran before. Report per item what changed and the gate results.
