# Intake Order

Staff open Intake Order from a customer's order list. The new-intake route is
`/orders/new/intake/:customerId`. The page uses disposable paper tags and the shared tag-print
dialog. Print tags and Cancel order are in the header menu. The header also opens the details
sheet for the order name, note, service, received date and due date.

## Capture and classify

Open Garments from the Items capture menu. Scan an eight-character garment tag and take one
photo. The camera resets for the next garment. Each photo uploads to Firebase Storage and
then gets its own `LaundryPhotos` row. The first successful save creates the `PENDING`
`OrderForm` header. Later uploads queue behind that first write and use its order ID.
A live tag can occur once per order. A removed tag can be scanned again.

Each photo row has the order ID, tag in `item_id`, image URL, Bangkok timestamp and the
staff actor. Its `orderitem_id` starts blank. In a garment row sheet, tap the photo to pick an
item or retry a failed upload or save. Remove soft-deletes a saved photo. Document and Customer
assets photos still open from the capture menu and are written to `OrderImages` at approval.

Closing the garment camera requests one MagicwashAI run after all garment photos are saved.
The run includes the saved, uncategorized garments awaiting analysis. The page shows the
photo count and elapsed time; the first status check is after 25 seconds, then every five seconds, with a ten-minute limit.
Staff can use Analyse again for uncategorized photos. A later camera session sends any new
uncategorized photos. Suggestions group the garments under active item types. Missing or
unknown suggestions and gateway failures leave the garments Uncategorized. Staff can assign
types manually from the row sheet. AI preserves manual assignments.

## Approve

The Approve button is disabled during uploads, garment writes, cancellation, or AI analysis,
and while any garment is Uncategorized. Approval sends the final order details, each item
type and its tags, and any DOCUMENT or BELONGING images. The API checks that every live tag
appears exactly once and every selected item is active. It updates the header, appends one
`OrderItemForms` line per group with quantity equal to its tag count, batch-links the photos
to those lines, and appends the order images. It then uses the work-order approval path to
set `APPROVED` and provision JobTickets and Tagging scores from the linked photos.

A fully successful approval replaces the page with order detail. If some writes fail, the
page displays the order ID, status and affected stages with an Open order link for recovery.
If item lines have already been written, staff finish from order detail to avoid adding
duplicate lines.

## Continue or cancel

Order detail offers Continue intake for a PENDING order with no item lines. The route
`/orders/:orderId/intake` loads its header and live garment photos. Garments start
Uncategorized and unanalysed. Closing the garment camera or pressing Analyse again starts
analysis. Header edits after the first photo save, type choices, and document or belonging
photos are submitted with approval. Leaving the page preserves the saved header and
garment photos.

The header menu asks “Cancel this order?” before leaving. Confirmation waits for queued
writes, sets an existing PENDING order to CANCELLED, and leaves the saved photos available.
If the order has yet to be created, confirmation just closes the page.

The staff-authenticated routes and their shapes are listed in
[Backend Operations](../../architecture/backend/operations.md#order-intake-routes).
The [AI gateway client](../../architecture/ai-gateway-client.md#intake-photo-classification)
describes the task protocol.
