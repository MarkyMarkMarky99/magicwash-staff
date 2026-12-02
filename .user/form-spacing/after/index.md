# Form spacing screenshots (after)

Viewport: 920x735, app column 390 px wide (shots cropped to the column, 390x735), same as the before run. Same routes, ids and data as before/index.md. Scroll container is an inner div, so JSON tops are viewport-relative with the form body scrolled to top. For dialog/overlay forms (order-tag-print-confirm, corporate-add-item, customer-package-transaction, order-item-form, order-package-usage) the JSON holds only the overlay's own elements, as in the before run.

| form-key | route/hash | screenshots | JSON | result | notes |
|---|---|---|---|---|---|
| customer-create | `#/customers/new` | 2 | yes | PASS |  |
| customer-edit | `#/customers/cbcc555a/edit` | 2 | yes | PASS |  |
| appointment-create | `#/new-booking?customerId=cbcc555a` | 2 | yes | PASS |  |
| customer-package-create | `#/customer-packages/create` | 2 | yes | PASS |  |
| invoice-create | `#/invoices/create?customerId=34f178bc&orderId=eec3e710` | 5 | yes | PASS | order of invoice INV261059284441, 8 line items |
| invoice-payment-create | `#/invoices/payments/create?invoiceNumber=INV261059284441` | 2 | yes | PASS |  |
| invoice-payment-review | `#/invoices/payments/review?invoiceNumber=INV261059284441&paymentId=pay_a2c911dd-8f6c-4d7b-a6e8-18a1def1dce4` | 2 | yes | PASS | confirm/reject never clicked |
| issue-report-create | `#/issue-reports/new` | 1 | yes | PASS | fits without scrolling |
| issue-report-detail | `#/issue-reports/ISS-72adcdca` | 2 | yes | PASS |  |
| order-create | `#/orders/new` | 2 | yes | PASS |  |
| order-edit | `#/orders/eec3e710/edit` | 1 | yes | PASS | fits without scrolling |
| order-item-form | `#/orders/eec3e710?orderAction=item` (order > + > Add item > ITM-0047) | 1 | yes | PASS | 'Add item to order' never clicked |
| corporate-add-item | `#/orders/new/corporate/45018a40` (Add item not on the list) | 1 | yes | PASS | dialog; cancelled |
| order-tag-print-confirm | `#/orders/eec3e710` (print tags dialog) | 1 | yes | PASS | dialog; cancelled, nothing printed |
| order-package-usage | `#/customers/d2ec63e7/orders?order=eaf9a15e&packageUsage=1` | 1 | yes | PASS | fits |
| customer-package-transaction | `#/customer-packages/54a57cb4?transaction=1` | 2 | yes | PASS |  |
| package-create | `#/packages/new` | 2 | yes | PASS |  |
| price-list-create | `#/price-list/new` | 3 | yes | PASS |  |
| price-list-edit | `#/price-list/8c71c366/edit` | 3 | yes | PASS | ITM-0047 |
| price-list-item-create | `#/price-list/items/new` | 2 | yes | PASS | bare route shows the category/subcategory form-error, same as before |
| staff-edit | `#/staff/5b2b38fb/edit` | 2 | yes | PASS | staff B |
