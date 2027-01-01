# Appointment schedule order

Staff arrange the day's appointments by hand on the schedule page: press and hold a card for
350 ms, it lifts, then drag it within its time slot or into another one.

## Saved order

- `RouteOrder` (column S of the Appointments sheet, nullable number) is the position inside one
  date and time slot, starting at 1. Cards without a position follow the positioned ones.
- `PATCH /api/appointments/route-order` saves the whole destination slot as shown in the current
  Pickup or Delivery tab. Customer service, delivery and admin may call it.
- A move changes the position and the time slot only. Status stays the same and nobody reconfirms.
- The server answers 409 when a listed card is no longer on that date or slot; the page shows the
  error and reloads the list. Two people arranging the same slot: the last save wins.
- Changing the date or time slot through the normal update clears `RouteOrder`.
- Pickup and Delivery are ordered separately. A legacy `PICKUP_DELIVERY` card appears in both tabs
  but has one position, so ordering one tab can shift it in the other.

## On the page

- Completed, cancelled and no-show cards do not lift, nor does a card with its swipe actions open.
- Lifting opens every slot; an empty slot shows "Drop here", which stays below the placeholder while
  the card is over it so the list does not shift out from under the finger.
- The card stays where it was dropped while saving and returns if the save fails.
- After a move to another slot, a bar offers Undo for 5 seconds. Undo restores the original slot
  and order.
- A firm press works as a hold. Pressure itself is not read, because most phones do not report it
  reliably to web pages.
