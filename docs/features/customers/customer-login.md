# LINE customer sign-in

Phases 1–4 are built on the server. Release is pending client integration and the cutover in the [customer login plan](../../plans/customer-login.md).

## Routes

Paths below are relative to `/api`. Customer and invoice-link reads use the standard success envelope.

| Method and path | Caller | Data |
| --- | --- | --- |
| `POST /customer-auth/line-exchange` | LIFF access token | Submit `{ accessToken }`. Returns `{ customToken, linkState }`. |
| `POST /customer-auth/magic-link-exchange` | One-time code | Submit `{ code }`. Returns `{ customToken, linkState: "linked" }`. |
| `POST /customer-bot/magic-links` | LINE or Messenger Worker | Submit `{ userId }` with `x-customer-bot-secret`. Returns `{ linkState, url }`. |
| `GET /customer-app/me` | Linked or unlinked | Returns `{ linkState, canRegister, profile }`. Profile is null when unlinked and includes nullable `customerType` when linked. |
| `POST /customer-app/registration` | Unlinked with a pending identity | Submit `customerName`, `phone`, `address`, `email` and optional `location`. Returns profile. |
| `GET /customer-app/appointments` | Linked | The customer's live appointments in ascending date and slot order. |
| `POST /customer-app/appointments` | Linked | Submit `appointmentType`, `appointmentDate`, `timeSlot`, optional `notes` and one `orderId` for a delivery. Returns the appointment as `PENDING`. |
| `POST /customer-app/move-appointment` | Linked | Submit `{ appointmentId, expected, destination }`. Returns the updated appointment as `PENDING`. |
| `POST /customer-app/cancel-appointment` | Linked | Submit `{ appointmentId, expected }`. Returns the retained appointment as `CANCELLED`. |
| `GET /customer-app/orders` and `GET /customer-app/orders/:id` | Linked | OrdersView fields and `photos` with `imageUrl` and `label`. |
| `GET /customer-app/invoices` and `GET /customer-app/invoices/:number` | Linked | InvoicesView fields, including invoice lines, adjustments and payments. |
| `POST /customer-app/slips` | Linked owner | Submit `invoiceNumber`, `proofFile`, `proofFilename` and `proofContentType`. |
| `POST /invoice-links/:key/slip` | Valid invoice link | Submit the same file fields. The invoice comes from the key. |
| `POST /customer-app/link-requests` | Unlinked | Submit `phone` and optional `name`. |
| `POST /customer-bot/link-requests` | LINE or Messenger Worker | Submit `userId`, `phone` and optional `name` with `x-customer-bot-secret`. |
| `GET /customer-link-requests` | Admin, Customer Service | List open requests and matching customers. |
| `POST /customer-link-requests/:id/approve` | Admin, Customer Service | Submit `customerId` and `verificationMethod` (`called_phone` or `known_chat`). |
| `POST /customer-link-requests/:id/reject` | Admin, Customer Service | Reject the open request. |
| `GET /customers/:id/linked-accounts` | Admin, Customer Service | List verified accounts for the customer. |
| `DELETE /customers/:id/linked-accounts/:identityId` | Admin, Customer Service | Revoke a verified binding. |
| `POST /customer-link-requests/telegram-staff` | Admin | Register `telegramUserId` and an active approver's `staffId`. |
| `POST /customer-link-telegram` | Telegram | Receive approval bot `callback_query` updates. |
| `GET /invoice-links/:key` | Public | One invoice through a signed key or an eligible legacy invoice number. |
| `GET /invoices/:id/link` | Admin, Customer Service, Billing | Returns `{ url }` for staff to share. |

Contracts live under `contracts/customer-auth`, `contracts/customer-app`, `contracts/invoice-links` and `contracts/customer-links`. A delivery booking for a foreign order or a read for a foreign order or invoice returns 404. Appointment lists are owner-scoped. Appointment IDs have no customer detail route. The customer ID comes from the authenticated identity.

LINE confirms the channel and access-token expiry. The profile endpoint supplies the LINE user ID, scoped to the chatbot account `@990pnufi` in the identity database. The API returns a Firebase custom token. The LINE app exchanges it for a Firebase ID token and sends that token as `Authorization: Bearer`. Customer sessions require provider `custom`, a `customer:<identity UUID>` subject, and an original LINE sign-in under 12 hours old. The API resolves the identity every time. Revocation invalidates an existing session immediately. Staff routes refuse customer subjects, including those with a Google provider.

### Magic links

The Worker issues a link for a verified room using the same secret and room user ID as the link-request route.
An unlinked room gets `{ linkState: "unlinked", url: null }`. A linked room gets the web app URL with
`#magicCode=<code>`. The browser posts the code after the customer presses to sign in. A GET cannot consume it.
Codes expire in ten minutes. Invalid, expired, used and revoked codes receive the same 401 response.

The exchanged Firebase session carries the `magic-link` channel and the binding version. It can read the
profile, orders, invoices and appointments, request or change an appointment, and submit a slip for an owned invoice for up
to one day after sign-in. Registration and link requests require a LINE app session. The API rechecks the binding
on each request, so unlinking cancels unused codes and ends existing sessions.

## Registration and booking

A LINE ID already recorded on a live customer requires staff help while the identity is unlinked. Open link requests, former customer bindings and pending identities already attached to a customer are also held for staff. `GET /customer-app/me` returns `canRegister: false` for these identities. The registration transaction checks eligibility again before saving. A prospect identity with no customer, hold or open link request can register, including after staff reject a link request.

Registration shares staff label allocation and digit-only phone comparison. A known phone returns 409 with `duplicate_phone` and `canRequestLink: true` in the details so the app can offer the link form. The label is claimed in CustomerIDMapping before the database write. The database transaction rechecks phone and label, inserts Customers with its LINE copy, attaches the person and verifies the same identity. A definite rejection releases the request's claim. A failed commit acknowledgement retains the claim for staff to verify. The label sheet uses a read and an update, so simultaneous claims across API instances still have a sheet-side race.

The LINE app and bot share the booking service. New customer requests and moves are saved as `PENDING`; staff confirm them from Pending Requests. Staff-created appointments start as `CONFIRMED`. The server snapshots the address and contact details from Customers when creating a request.

- Dates and lead times use Bangkok time. Pickup requires at least 60 minutes until the slot starts. Delivery requires at least 24 hours, including for moves. Both types allow day 14 and exclude Tuesdays.
- A new pickup returns 409 with `error.details.code` set to `open_order` while the customer has an order whose status is neither `COMPLETED` nor `CANCELLED`. This check reads the customer app’s Orders source fresh, ignores rows with no order ID and returns the standard server error if the source is unreadable. An active pickup also blocks another pickup. An open order does not block moving an existing pickup or cancelling any appointment.
- App delivery requests require one owned order. A completed or cancelled order and an active delivery for the same order each return 409. Separate open orders can each have a delivery. Active appointments are live `PENDING`, `CONFIRMED` or `IN_TRANSIT` rows dated today or later.
- Customers can move or cancel only their own `PENDING` or `CONFIRMED` appointment dated after today. Moves use the destination lead time and duplicate rules, excluding the moved row. Moving clears the saved route order. Cancellation keeps the row. Foreign or missing appointments return 404.
- `expected` is `{ appointmentDate, timeSlot, status }` from the displayed appointment. `destination` is `{ appointmentDate, timeSlot }`. Dates use `yyyy-MM-dd`. A changed snapshot or an active duplicate returns 409. A repeated press against an already changed row can receive 409, with no second write or notice. Read the current state after a conflict or lost response.
- Create, move and cancel use the same per-customer transaction lock and resolve the identity again inside the transaction. Move and cancel lock the owned row before checking its snapshot.

After commit, the API sends staff Telegram notices for new, moved and cancelled requests. New and moved notices say the request awaits confirmation. The existing LINE app registration welcome is unchanged. The bot card routes send no customer push. Delivery errors are logged by notice type and do not affect the result.

### LINE bot confirm cards

All five routes use `POST`, `x-customer-bot-secret` for the LINE channel, and `userId` from the signed LINE event. Responses use the standard envelope and return 200 on success. The cards use the existing registration service, require email, and store the optional map pin in `location`. Place instructions can go in the next pickup's `notes`.

| Method and path | Body (in addition to `userId`) | Success data |
| --- | --- | --- |
| `POST /customer-bot/card-context` | Empty | `{ linkState }` for `unlinked` or `waiting_for_approval`. For `linked`, also returns `profile`, `appointments`, `pickupBlockedByOpenOrder` and `pickupAvailability`. This read does not create an identity. |
| `POST /customer-bot/registration` | `customerName`, `phone`, `address`, `email` and optional `location` | `{ linkState: "linked" }` after registration or for an already linked account. A known phone takes the existing link-request path and returns its generic acknowledgement. An account already waiting, held or rejected receives the same acknowledgement without a write. |
| `POST /customer-bot/appointments` | `appointmentDate`, `timeSlot`, optional `notes` | Pickup request as `PENDING`. |
| `POST /customer-bot/move-appointment` | `appointmentId`, `expected`, `destination` | Moved appointment as `PENDING`. |
| `POST /customer-bot/cancel-appointment` | `appointmentId`, `expected` | Retained appointment as `CANCELLED`. |

`profile` is `{ customerName, address }`. Each editable appointment has
`{ appointmentId, appointmentType, appointmentDate, timeSlot, status, moveAvailability }`.
Availability is an array of `{ appointmentDate, timeSlots }`. An active pickup or an open order leaves
`pickupAvailability` empty. `pickupBlockedByOpenOrder` is a boolean with no order details, so the bot
can explain the block and send the app link. `moveAvailability` applies the appointment’s lead time
and duplicate rule after excluding that row. The bot can manage an existing delivery appointment.
Requests for new delivery appointments start in the app.

Appointment writes return `{ appointmentId, appointmentType, appointmentDate, timeSlot, status, notes }`.
Without a verified live customer they return 403 with `details.linkState` of `unlinked` or
`waiting_for_approval`. The waiting state covers open requests and held accounts.
It exposes no phone match, profile, or appointment data.

## Invoice links

Invoice links are deterministic HMAC codes. The staff page copies the server-supplied customer app URL with its `invoiceKey` parameter. Plain numbers work only for invoices issued strictly before `INVOICE_LINK_LEGACY_CUTOFF`. Both forms exclude drafts and deleted invoices. The server requires a valid shared secret and cutoff for either form. The linked owner route works independently of the public link configuration.

The former `/api/portal` routes are closed. Delivery tracking retains its public route.

## Payment slips

Send bare base64 with JPEG, PNG or WebP bytes, up to 1,000,000 decoded bytes. The API verifies the declared type against the file signature. The invoice number comes from the validated owner lookup or invoice link. The file is uploaded to Firebase Storage by the existing service account. Set `FIREBASE_STORAGE_BUCKET` only to override
`<FIREBASE_PROJECT_ID>.firebasestorage.app`. The service account must have Storage Object Creator
(`roles/storage.objectCreator`) on that bucket. The prior live upload was refused. Verify bucket IAM with the deployed service account before release.
Staff review the tokenized proof via the Payments row.

The response contains `paymentId`, `invoiceNumber`, `status`, `amount` and `reasonCode`. SlipOK is called with logging enabled for its receiver and duplicate checks. A positive amount in baht and a transfer reference are required for automatic verification. A failed check, unreadable slip or SlipOK outage leaves the proof and a pending row for staff. Verified Payments rows are the source of the balance. The API does not call Apps Script to record or sync the slip.

The API uses a Postgres advisory lock around an authenticated Payments read and the write. The same invoice and file bytes return the existing payment through either endpoint, including its current review status. A verified reference or matching file digest already counted on another invoice leaves the new submission pending. Staff review uses the same lock and refuses to verify a duplicate. For unreadable images with different bytes and no provider reference, staff compare the bank transfer during review.

## Account linking and Telegram

A valid submission always returns the same acknowledgement, including when a request is already open or the account has reached its three requests for that Bangkok day. The response never includes match results. The Worker uses the room's user ID from its signed platform event. The API derives the platform and shop account from the Worker secret.

The staff list returns all live phone matches, with customer codes, last order dates and verified accounts. When both the prospect and a matching customer have a profile, the API returns both for staff review. Approval preserves both profiles and replaces the pending binding when moving to a different person or keeping conflicting profiles separate. Staff need to check the person before approving. The API rechecks that the customer still matches the submitted phone and refuses a second decision. Unlink immediately revokes the binding and updates the legacy LINE copy if it held that account.

Set Telegram's webhook on the approval bot for `callback_query` updates and configure the webhook secret and single staff group. Telegram notices and buttons are in Thai. Open the staff screen through
`/#/customer-link-requests?request=<uuid>` at `CUSTOMER_APPROVAL_STAFF_URL`, which defaults to
`https://staff.magicwash-laundry.com`. Notices show the channel, name, last four phone digits and matching customer codes. One match enables approval by phone call or known chat. The confirmation is signed for the pressing Telegram user and only registered, active approvers can decide. If the phone is no longer a unique match at confirmation, staff choose the customer in the staff app. Staff and Telegram use the same decision operation. A successful decision removes the notice buttons and keeps the channel, actor, Bangkok time and approved customer code in its text.
Telegram notices, message edits and customer messages are best effort. Failed notice and slip-upload HTTP responses
log the provider name and HTTP status without including credentials, URLs or personal data.

## Backfill and database access

Run `node --import tsx scripts/one-off/customer-identity-backfill.ts` for a dry run. Each review row reports the customer ID and a reason code without the LINE user ID. Add `--write` for the first approved automatic import. Automatic carryover requires a valid LINE user ID, `UpdatedBy=liff` and an empty `UpdatedAt`. An existing pending identity must already name the same customer. Carryovers record `legacy_carried_over_unverified`. Run with `--cutover` after the last sheet import to list remaining candidates without automatic carryover.

After staff check a legacy candidate, pass the customer IDs and the confirming staff member's StaffId. The confirmation run processes only the named customers and works during cutover too.

```sh
node --import tsx scripts/one-off/customer-identity-backfill.ts --confirm=customerId1,customerId2 --confirmed-by=staffId --cutover
```

Add `--write` to apply the reviewed confirmations. The identity records `legacy_confirmed_by_staff` and the supplied StaffId. Shared LINE IDs, revoked or deleted identity history, and identities or persons that name another customer are refused. A compatible unassigned pending identity can be verified in place. A separate existing person for the target customer still requires review. Re-running preserves verified rows and their audit history.

The server's Postgres role needs schema usage for `app_data`, `sheets_current` and `ops`, live read/write access to Customers and Appointments, and SELECT on the customer compatibility view for identity resolution and backfill. Grant SELECT, INSERT and UPDATE on `ops.customer_identities` and `ops.persons` with matching RLS policies. The identity-promotion trigger also needs SELECT and UPDATE on `ops.customer_notes` for the pending profile it promotes. Apply these permissions to the server database role only. The Phase 3 SQL lives in [db/migrations](../../../db/migrations/20270103010000_customer_link_requests.sql), using the same directory structure as the database checkout. Apply it after the identity and Customers migrations. Grant the API role SELECT, INSERT and UPDATE on `app_data.customer_link_requests`, and SELECT and INSERT on `app_data.customer_link_telegram_staff`, with matching RLS policies for that role. Both tables deny public client access. Apply [the Phase 4 SQL](../../../db/migrations/20270103020000_customer_magic_links.sql)
for `app_data.customer_magic_links` and grant the API role SELECT, INSERT and UPDATE with matching RLS policies.
The table stores the hash, expiry, use time, identity ID and binding version. It denies public client access.

The test `tests/server/unit/modules/customer-app/customer-phase-one.postgres.dry-test.ts` uses the six identity-related SQL files from the MagicwashAI checkout and the link-request and magic-link SQL in an in-memory PGlite test database. Set `CUSTOMER_IDENTITY_MIGRATIONS_DIR` to use another local checkout. The runtime environment variables and remaining release checks are in the [plan](../../plans/customer-login.md).
