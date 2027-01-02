# LINE customer sign-in

Phase 1 server side is built. Release is pending the LINE app integration and the cutover in the [customer login plan](../../plans/customer-login.md).

## Routes

Paths below are relative to `/api`. Customer and invoice-link reads use the standard success envelope.

| Method and path | Caller | Data |
| --- | --- | --- |
| `POST /customer-auth/line-exchange` | LIFF access token | Submit `{ accessToken }`. Returns `{ customToken, linkState }`. |
| `GET /customer-app/me` | Linked or unlinked | Returns `{ linkState, canRegister, profile }`. Profile is null when unlinked and includes nullable `customerType` when linked. |
| `POST /customer-app/registration` | Unlinked with a pending identity | Submit `customerName`, `phone`, `address`, `email` and optional `location`. Returns profile. |
| `GET /customer-app/appointments` | Linked | The customer's live appointments in ascending date and slot order. |
| `POST /customer-app/appointments` | Linked | Submit `appointmentType`, `appointmentDate`, `timeSlot`, optional `notes` and one `orderId` for a delivery. Returns the confirmed appointment. |
| `GET /customer-app/orders` and `GET /customer-app/orders/:id` | Linked | OrdersView fields and `photos` with `imageUrl` and `label`. |
| `GET /customer-app/invoices` and `GET /customer-app/invoices/:number` | Linked | InvoicesView fields, including invoice lines, adjustments and payments. |
| `GET /invoice-links/:key` | Public | One invoice through a signed key or an eligible legacy invoice number. |
| `GET /invoices/:id/link` | Admin, Customer Service, Billing | Returns `{ url }` for staff to share. |

Contracts live under `contracts/customer-auth`, `contracts/customer-app` and `contracts/invoice-links`. A delivery booking for a foreign order or a read for a foreign order or invoice returns 404. Appointment lists are owner-scoped. Appointment IDs have no customer detail route. The customer ID comes from the authenticated identity.

LINE confirms the channel and access-token expiry. The profile endpoint supplies the LINE user ID, scoped to the chatbot account `@990pnufi` in the identity database. The API returns a Firebase custom token. The LINE app exchanges it for a Firebase ID token and sends that token as `Authorization: Bearer`. Customer sessions require provider `custom`, a `customer:<identity UUID>` subject, and an original LINE sign-in under 12 hours old. The API resolves the identity every time. Revocation invalidates an existing session immediately. Staff routes refuse customer subjects, including those with a Google provider.

## Registration and booking

A LINE ID already recorded on a live customer requires staff help while the identity is unlinked. `GET /customer-app/me` returns `canRegister: false`, and registration returns 403 even with a different phone number. The registration transaction checks the live LINE binding again before saving.

Registration shares staff label allocation and digit-only phone comparison. A known phone returns 409 with `duplicate_phone` in the details and directs the customer to the shop. The label is claimed in CustomerIDMapping before the database write. The database transaction rechecks phone and label, inserts Customers with its LINE copy, attaches the person and verifies the same identity. A definite rejection releases the request's claim. A failed commit acknowledgement retains the claim for staff to verify. The label sheet uses a read and an update, so simultaneous claims across API instances still have a sheet-side race.

Bookings use Bangkok time. A slot must start in the future, be on a day other than Tuesday, and fall within 14 days of today, including day 14. A live future appointment of any type blocks booking unless completed, cancelled, or no-show. For today, confirmed or in-transit pickups block another pickup. Confirmed or in-transit deliveries block another delivery for the same order. The server snapshots the address and contact details from Customers. The booking lock covers the duplicate checks and insert using one database connection.

After commit, the API sends the existing Thai staff Telegram notice for either write and the LINE welcome on registration. Delivery errors are logged by notice type and do not affect the request result.

## Invoice links

Invoice links are deterministic HMAC codes. The staff page copies the server-supplied customer app URL with its `invoiceKey` parameter. Plain numbers work only for invoices issued strictly before `INVOICE_LINK_LEGACY_CUTOFF`. Both forms exclude drafts and deleted invoices. The server requires a valid shared secret and cutoff for either form. The linked owner route works independently of the public link configuration.

The former `/api/portal` routes are closed. Delivery tracking retains its public route.

## Backfill and database access

Run `node --import tsx scripts/one-off/customer-identity-backfill.ts` for a dry run. Each review row reports the customer ID and a reason code without the LINE user ID. Add `--write` for the first approved automatic import. Automatic carryover requires a valid LINE user ID, `UpdatedBy=liff` and an empty `UpdatedAt`. An existing pending identity must already name the same customer. Carryovers record `legacy_carried_over_unverified`. Run with `--cutover` after the last sheet import to list remaining candidates without automatic carryover.

After staff check a legacy candidate, pass the customer IDs and the confirming staff member's StaffId. The confirmation run processes only the named customers and works during cutover too.

```sh
node --import tsx scripts/one-off/customer-identity-backfill.ts --confirm=customerId1,customerId2 --confirmed-by=staffId --cutover
```

Add `--write` to apply the reviewed confirmations. The identity records `legacy_confirmed_by_staff` and the supplied StaffId. Shared LINE IDs, revoked or deleted identity history, and identities or persons that name another customer are refused. A compatible unassigned pending identity can be verified in place. A separate existing person for the target customer still requires review. Re-running preserves verified rows and their audit history.

The server's Postgres role needs schema usage for `app_data`, `sheets_current` and `ops`, live read/write access to Customers and Appointments, and SELECT on the customer compatibility view for identity resolution and backfill. Grant SELECT, INSERT and UPDATE on `ops.customer_identities` and `ops.persons` with matching RLS policies. The identity-promotion trigger also needs SELECT and UPDATE on `ops.customer_notes` for the pending profile it promotes. Apply these permissions to the server database role only. The repository includes no new migrations.

The test `tests/server/unit/modules/customer-app/customer-phase-one.postgres.dry-test.ts` applies the six identity-related migrations from the MagicwashAI checkout to PGlite. Set `CUSTOMER_IDENTITY_MIGRATIONS_DIR` to use another local checkout. The runtime environment variables and remaining release checks are in the [plan](../../plans/customer-login.md).
