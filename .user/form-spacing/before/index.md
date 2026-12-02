# Form spacing screenshots (before)

Viewport: 920x735 window, app column 390 px wide (shots cropped to the column; resize_window to 390x844 could not produce a 390 px window, the app column is capped at 390 px so layout is the mobile layout). Scroll container is an inner div, so JSON tops are viewport-relative with the form body scrolled to top.

| form-key | route/hash | screenshots | JSON | result | notes |
|---|---|---|---|---|---|
| customer-create | `#/customers/new` | 2 | yes | PASS |  |
| customer-edit | `#/customers/cbcc555a/edit` | 2 | yes | PASS |  |
| appointment-create | `#/new-booking?customerId=cbcc555a` | 2 | yes | PASS | bare #/new-booking shows a 'valid customer required' error; customerId query added |
| customer-package-create | `#/customer-packages/create` | 2 | yes | PASS |  |
| invoice-create | `#/invoices/create?customerId=34f178bc&orderId=eec3e710` | 5 | yes | PASS | needs customerId+orderId; real order of invoice INV261059284441 used (page, not overlay; 8 line items) |
| invoice-payment-create | `#/invoices/payments/create?invoiceNumber=INV261059284441` | 2 | yes | PASS | invoiceNumber query required |
| invoice-payment-review | `#/invoices/payments/review?invoiceNumber=INV261059284441&paymentId=pay_a2c911dd-8f6c-4d7b-a6e8-18a1def1dce4` | 2 | yes | PASS | reached from invoice detail > payments > pending payment; confirm/reject never clicked |
| issue-report-create | `#/issue-reports/new` | 1 | yes | PASS | fits without scrolling |
| issue-report-detail | `#/issue-reports/ISS-72adcdca` | 2 | yes | PASS | detail page with status-change fieldset |
| order-create | `#/orders/new` | 2 | yes | PASS |  |
| order-edit | `#/orders/eec3e710/edit` | 1 | yes | PASS | fits without scrolling |
| order-item-form | `#/orders/eec3e710?orderAction=item (Add item > ITM-0047)` | 1 | yes | PASS | fits; 'Add item to order' never clicked |
| corporate-add-item | `#/orders/new/corporate/45018a40 (Add item not on the list)` | 1 | yes | PASS | dialog; Beyond (corporate); cancelled |
| order-tag-print-confirm | `#/orders/eec3e710 (print tags dialog)` | 1 | yes | PASS | dialog; cancelled, nothing printed |
| order-package-usage | `#/customers/d2ec63e7/orders?order=eaf9a15e&packageUsage=1` | 1 | yes | PASS | customer Punch Aonny > order > Use package credit; fits |
| customer-package-transaction | `#/customer-packages/54a57cb4?transaction=1` | 2 | yes | PASS | package detail > ADD TRANSACTION |
| package-create | `#/packages/new` | 2 | yes | PASS |  |
| price-list-create | `#/price-list/new` | 3 | yes | PASS |  |
| price-list-edit | `#/price-list/8c71c366/edit` | 3 | yes | PASS | ITM-0047 |
| price-list-item-create | `#/price-list/items/new` | 2 | yes | PASS | bare route shows a form-error asking for category/subcategory (that is part of the captured state) |
| staff-edit | `#/staff/5b2b38fb/edit` | 2 | yes | PASS | staff B |
