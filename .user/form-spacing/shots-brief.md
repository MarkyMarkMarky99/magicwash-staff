# Form spacing screenshots (PHASE)

Take screenshots of every form below in the user's own signed-in Chrome via the Claude in Chrome tools (`mcp__claude-in-chrome__*`; load them with ToolSearch first). App: `http://localhost:3000/` (hash router).

## Hard rules
- Read-only. NEVER click Save, Submit, Create, Confirm, Print, Delete, Pay, or anything that writes data. Opening a dialog/overlay is fine; close it with its Close/Cancel control.
- Do not type into fields except where noted. Do not edit any repo file.
- Call `tabs_context_mcp` first, open ONE new tab with `tabs_create_mcp`, work only there, close it at the end.
- A Vite error overlay about `/scanic-ml/ort-wasm-simd-threaded.mjs` may appear: it is a known pre-existing dev issue. Remove it with `javascript_tool`: `document.querySelector('vite-error-overlay')?.remove()`. Never press Escape for it (Escape closes form overlays).
- Viewport: call `resize_window` to 390x844 before shooting.
- If a form cannot be reached (needs data that does not exist, login wall, error), record BLOCKED with the reason and move on. Never substitute another page.

## For each form
1. Navigate, wait until real content is shown (no skeletons).
2. Take screenshots top to bottom: screenshot, then scroll the form body, repeat until the bottom (submit area) is visible. Use `save_to_disk: true`; copy each saved file to `C:\MagicwashGemini\webapp-vue\.user\form-spacing\PHASE\<form-key>-<n>.jpg` (use Bash `cp`).
3. Run this measurement with `javascript_tool` and save its JSON result to `.user/form-spacing/PHASE/<form-key>.json`:
```js
(() => { const els=[...document.querySelectorAll('section, fieldset, .form-toggle-input, [role=alert], .field-error, p')].filter(e=>e.offsetParent && e.getBoundingClientRect().height>0); const r=els.map(e=>({tag:e.tagName.toLowerCase(), cls:(e.className&&e.className.baseVal===undefined?e.className:'').toString().slice(0,60), text:(e.innerText||'').trim().slice(0,30), top:Math.round(e.getBoundingClientRect().top+scrollY), bottom:Math.round(e.getBoundingClientRect().bottom+scrollY)})); return {hash:location.hash, items:r}; })()
```

## Forms (form-key: how to reach)
- customer-create: `#/customers/new`
- customer-edit: `#/customers/cbcc555a/edit` (test customer KLX)
- appointment-create: `#/new-booking`
- customer-package-create: `#/customer-packages/create`
- invoice-create: `#/invoices/create`
- invoice-payment-create: `#/invoices/payments/create` (find the in-app entry if a query is required)
- invoice-payment-review: `#/invoices/payments/review` (reach from an invoice with a pending payment if a query is required)
- issue-report-create: `#/issue-reports/new`
- issue-report-detail: open any report from `#/issue-reports`
- order-create: `#/orders/new`
- order-edit: open any order, use its edit action (`#/orders/<id>/edit`)
- order-item-form: the add/edit item form inside an order (find it from order detail or order create)
- corporate-add-item: `#/orders/new/corporate/<customerId>` for a corporate customer, then open its Add item dialog
- order-tag-print-confirm: the tag print confirm dialog from an order (open, do NOT confirm print)
- order-package-usage: the package usage overlay from a customer detail page that has a package
- customer-package-transaction: the transaction form for a customer package
- package-create: `#/packages/new`
- price-list-create: `#/price-list/new`
- price-list-edit: open any price-list row, edit (`#/price-list/<id>/edit`)
- price-list-item-create: `#/price-list/items/new`
- staff-edit: `#/staff/<staffId>/edit` from the staff list

## Report
A table: form-key, route/hash reached, number of screenshots, JSON saved yes/no, PASS or BLOCKED + reason. Also write it to `.user/form-spacing/PHASE/index.md`.
