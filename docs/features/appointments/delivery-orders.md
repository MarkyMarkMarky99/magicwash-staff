# Delivery order links

A delivery appointment can link any number of work orders for its customer. Each
linked order must exist and have a status other than CANCELLED. Legacy PICKUP_DELIVERY rows
can also carry delivery links.

Create and PATCH accept a deliveryOrderIds array or a single deliveryOrderId.
The API trims IDs, removes duplicates in first-seen order, and rejects commas
inside an ID or blank array entries. When both fields are supplied, they must
describe the same links.

PATCH replaces the full list when deliveryOrderIds is supplied. An empty array,
null, or an empty scalar clears the links. Leaving both fields out preserves
the links. Rows with multiple links require deliveryOrderIds for link edits.

The Appointments sheet stores the comma-joined list in DeliveryOrderID. List,
detail, create, and update responses return deliveryOrderIds. Detail, create,
and update also return deliveryOrderId for a single link and null otherwise.

Tapping an appointment card opens the linked order when there is exactly one link. With no link or
several links, or when the signed-in role cannot read orders, it opens the customer page.

Completing a delivery appointment closes the linked work orders and their open tickets. A partial
cascade returns the order IDs in `failedOrderIds`. The completed appointment card offers
**Finish closing** for appointments with delivery links so staff can repeat the same status
update, including when an order is already completed and some of its tickets are open. On the
work-order detail page, **Finish closing** appears when the completed order has open tickets
and the signed-in role can update it. An incomplete order retry reports `failedTicketIds` when known.
