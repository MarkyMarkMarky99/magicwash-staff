# Account link requests

Existing customers can sign in to the LINE app before their LINE account is tied to their shop
record. They send a request with a phone number; staff check who the person is and approve one
customer or reject. Approving the wrong customer shows one customer's orders to another person.
The API and its rules are described in [Customer login](./customer-login.md).

## Page

- Route `/customer-link-requests` (`customer-link-requests`), permission
  `GET /customer-link-requests`, parent `customer-list`. Entry points: the customer list header and
  the navigation drawer.
- Query `request=<id>` opens that request's sheet and scrolls its row into view (the Telegram button
  links here). An id that is no longer open shows a notice and is removed from the URL.
- The page is excluded from `KeepAlive`, so each visit reads the open requests again. Link data is
  always read fresh, never from cache.

## Deciding

- Nothing is preselected: staff pick a customer, even with a single match, and how they checked it.
- A second step names the customer before the write. Reject has its own confirmation step.
- With no match only Reject is offered; the customer record's phone number has to be corrected first.
- Existing linked accounts and differing profile texts are shown on the match. Neither profile is
  changed.
- A `409` closes the sheet, says the request was already decided or the data changed, and reloads.

## Linked accounts

Customer detail shows a "Linked accounts" section to roles with
`GET /customers/:id/linked-accounts`. It loads on its own after the page. Unlink is offered with the
matching `DELETE` permission and is confirmed in a route-owned overlay (`unlink=<identityId>`).

## Telegram approvers

Admins register a colleague's Telegram ID against an active staff member who may approve links. The
API offers no list of registered approvers.
