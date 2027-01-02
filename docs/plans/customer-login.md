# Customer login, customer API and account linking

Status: Phases 1–4 are built on the server. Release, LINE app and Worker integration, staff UI, and database rollout are pending. The owner decisions below are approved.
Replaces steps 2 and 3 of `single-api-gateway.md`. That plan still owns everything else.

## Goal

1. A customer signs in once per channel and sees only their own data.
2. The LINE customer app (`webapp-react`, project `magicwash-liff`) reads and writes through this API,
   so appointments and customers land in Supabase at once.
3. An existing customer gets linked from chat: the bot asks for the phone number, staff confirm.
4. Other channels (Messenger first) can be added without changing pages or data routes.

## What is true today

- The LINE app's server never checks who is calling. The browser sends a customer ID, order ID or
  invoice number and gets the matching rows. `?orders&custId=` and `?photos&orderId=` open with no sign-in.
- LIFF and the shop's LINE chat return the same user ID for one person (checked live on 2027-01-02).
- 74 of 517 customers have a LINE user ID in `Customers.Line`; none of those IDs is shared. Another 111
  have other text there, such as a display name. 16 phone numbers belong to more than one customer.
- Supabase already has the right tables: `ops.customer_identities` (platform, account, platform user
  ID, `pending` / `verified` / `revoked`, who verified it and how) and `ops.persons`. The chatbot reads them.
- The chatbot checks LINE and Messenger signatures and keeps the platform user ID in code. The model has
  no tools. It can already propose a phone number, accepted only if the customer typed it.
- Booking, registration and payment records still go through Apps Script, which also sends the staff
  Telegram notices and the customer's LINE welcome message.
- Since 2027-01-02 the LINE app refuses a phone number the shop already knows, and tells the customer to
  contact the shop. The shop has no screen to finish that job.

## Design

### One identity record

`ops.customer_identities` is the only answer to "which customer is this account?". One customer may have
several verified identities. One account has at most one active identity (already enforced by an index).
`Customers.Line` stays as a copy for the old app until its endpoints are gone. It holds one LINE account, the
first one linked. A second LINE account does not replace it, and unlinking changes it only when that account is
the one held there: to another verified LINE account if there is one, else to empty. Editing that text field in
the staff app never links an account.

How records change, within the rules the database already enforces:

- **Registration** reuses the account's pending identity and person if the bot already made them, gives the
  person the new customer, then verifies the identity.
- **Approval** uses the customer's existing person if another channel created one. If the requesting identity
  belongs to a different person, that identity is retired and a new one is inserted for the right person.
- **Unlink** revokes. A revoked identity is never revived: linking again needs a new sign-in and a new row. The
  chatbot's own identity helper does not do this, so the new operation must.
- **Conflicting profiles** (the customer and the prospect both have one) are shown to staff. Nothing is merged
  or overwritten automatically.

### Sign-in

Each channel proves the platform user ID in its own way. After that everything is the same.

| Channel | Proof |
|---|---|
| LINE app | LIFF access token. The server asks LINE that the token belongs to our LINE Login channel and has not expired, then asks LINE for the user ID with that same token. |
| Chat bot (LINE, Messenger) | The signed webhook. The Worker sends its own secret and the room's user ID with each call. |
| Magic link | A verified room gets a single-use code from the Worker API. The browser exchanges it only after the customer presses to sign in. |

Both LINE paths map to the chatbot's existing account key, `@990pnufi`. Each Worker secret fixes the platform
and account it may speak for and opens only the bot's routes. A user ID or profile sent by a browser is never proof.

For the LINE app and magic links, the server then issues a **Firebase custom token** in the Firebase project staff
already use. The app exchanges it for a normal Firebase sign-in, and every request carries the Firebase ID token.
The Firebase user ID is the identity row's ID with a `customer:` prefix, and holds no customer ID.

- The API looks the identity up on every request, so unlinking takes effect at once although a Firebase token
  lives an hour. A new link is a new row, so an old sign-in can never come back to life.
- The first sign-in creates a pending identity, or reuses the one the bot made. Registration verifies that same
  row, so the sign-in continues. If approval replaced the row, the app signs in again.
- The custom token carries these claims set by our server: how the person signed in (LINE app or magic link) and when.
  The customer gate reads the channel and the age limit from them: 12 hours for LINE, where a new sign-in is
  silent, and one day for magic links. A Firebase refresh keeps the original time. The gate accepts only a
  custom-provider sign-in with a `customer:` user ID. A magic-link token also carries the verified binding version,
  which the API checks on each request. Registration and link requests are available only with a LINE app sign-in.
- The shared staff verifier refuses every `customer:` user ID before it looks at the email, on the staff
  registration routes too. Refusing the custom provider alone is not enough, because a Firebase user can later
  attach a Google account.
- **Firebase Storage rules, done on 2027-01-02:** the rules used to let anyone, with no sign-in, list, upload and
  delete files. The owner decided that only a device signed in with Google may use photos.
  The owner published `storage.rules` in the Firebase console; that file is the record of the live rules. A live check
  with no sign-in and with a customer token was refused for every action.
  - Customer sign-in uses custom tokens, so customers get no access. Listing is refused to everyone.
  - A staff-key session has no Firebase user and can no longer upload or delete.
  - Saved photo links carry their own token, and slips from the LINE app go through the server; both keep working.
  - Any Google account passes the rule, staff or not. File names are hard to guess and cannot be listed, so the
    remaining risk is unwanted uploads.

Firebase only says who is calling. The browser does not read Supabase directly, although Supabase accepts Firebase
tokens: that would need a second set of permission rules in the database, and orders and invoices are
still in the sheets. The same sign-in could be used for it later.

A caller is either **linked** (verified identity with a live customer) or **unlinked**. Unlinked callers can only
register or ask to be linked.

### Gateway

Two new modules behind the existing catch-all function:

- `customer-auth`: the exchange from a LINE token or magic code to a Firebase custom token.
- `customer-app`: everything a signed-in customer can do.

The gateway sends `customer-app` to a separate customer gate with its own short route list (channel and
linked/unlinked). Staff credentials are refused there, and customer sign-ins are refused everywhere else.
A customer is not a staff member and has no role. No customer route accepts a customer ID; an order,
appointment or invoice that belongs to someone else answers "not found".

The LINE app keeps calling its own address. A Vercel rewrite in its project forwards `/api/shop/*` here,
so no cross-site setup is needed.

### Routes

The built routes and contracts are listed in [LINE customer login](../features/customers/customer-login.md).

| Route | Caller | Notes |
|---|---|---|
| `GET /customer-app/me` | any | Link state; profile when linked |
| `POST /customer-app/registration` | unlinked | Creates customer, person and verified identity together |
| `POST /customer-app/link-requests` | unlinked | Phone number and optional name |
| `GET`, `POST /customer-app/appointments` | linked | |
| `GET /customer-app/orders`, `/orders/:id` | linked | Includes photos |
| `GET /customer-app/invoices`, `/invoices/:number` | linked | |
| `POST /customer-app/slips` | linked | Slip for one owned invoice |
| `GET /invoice-links/:key`, `POST /invoice-links/:key/slip` | none | View or send a slip for one invoice. The server checks a signed key or an invoice number issued before the cutoff. |
| `POST /customer-bot/link-requests` | Worker secret | The server fixes the platform and shop account. |
| `POST /customer-bot/magic-links` | Worker secret | Returns a one-time URL for the room's verified binding, or an unlinked result. |
| `POST /customer-auth/magic-link-exchange` | One-time code | Exchanges the code for a Firebase custom token. |
| `GET /customer-link-requests`, `POST /customer-link-requests/:id/approve`, `POST /customer-link-requests/:id/reject` | Customer Service, admin | Review open requests and decide once. |
| `GET /customers/:id/linked-accounts`, `DELETE /customers/:id/linked-accounts/:identityId` | Customer Service, admin | List verified accounts and revoke a binding. |
| `POST /customer-link-requests/telegram-staff` | Admin | Register an approver's Telegram ID. |
| `POST /customer-link-telegram` | Telegram webhook secret | Confirm and decide from the configured staff chat. |

Reads reuse the appointment service and the assembly in `PortalService`. The customer module adds ownership,
customer-facing rules and field selection.

Writes need one new piece: today each repository write opens its own connection, so customer, person, identity
and LINE copy cannot be saved together. One identity repository takes a transaction and a lock and is used by
registration, approval and unlink. Claiming the three-letter code stays outside it, in the sheet, with the
release-on-failure step it has now. This requires customers and appointments to be in Supabase, which they are.

Customers cannot edit their profile (owner, 2027-01-02). They ask in chat and staff change it. Opening this later
needs a change history first: who changed which field, from what, to what, and when. Today only the last editor
and time are kept.

Rules that exist only in the browser or Apps Script today move to the server:

- Booking: known time slots, no Tuesday, no slot already started, at most 14 days ahead. Today two different
  checks apply together, and the server keeps both results: refuse when the customer has any appointment after
  today that is not completed, cancelled or a no-show, whatever its type; refuse for today when an active one of
  the same kind exists (for a delivery, for the same order). A delivery needs exactly one order, as now; new: the
  order must belong to the customer. Status stays `CONFIRMED`, and the server makes the address copy itself.
- Registration: a known phone number creates no customer. The answer offers a link request.
- Both run under a per-customer or per-phone database lock, which replaces the Apps Script lock, so a double
  tap cannot create two rows.

Telegram notices and the LINE welcome message are sent by this API after the write. A failed notice is
logged and never fails the request.

### Linking an existing customer

1. The customer says they have used the shop before, or registration finds a known phone number.
2. The bot asks for the phone number used with the shop, and the name. Code, not the model, shows the number
   back with a Confirm button. Changing the number makes the old button useless.
3. On Confirm the Worker posts the link request for that room. The LINE app has the same form.
4. The answer is always the same: "We have your request. The shop will check and reply here." It never says
   whether the number exists or whose it is.
5. Staff see the request in the staff app: channel, chat name, the number given, and every customer with that
   number (16 numbers have several) with code, last order date and accounts already linked.
6. Staff check the person, then Approve one customer or Reject. They choose how they checked: called the
   number on file, or already know this chat as that customer. A recent order is not proof while any public
   route still shows orders by customer ID.
7. Approve verifies the identity and writes `Customers.Line` for LINE, in one transaction. The bot tells the
   customer they can now use the app.

A phone number alone never links an account, because anyone who knows it could open that customer's
orders. Automatic approval by SMS code can be added later as another way to check.

Storage: one new table, `app_data.customer_link_requests` (identity, phone and name given, channel, status,
decision, decided by, customer chosen). One open request per account and three accepted requests per Bangkok calendar day, including decided requests. Both limits follow the channel account across identity replacements. The API also stores the approval message and a one-to-one mapping between Telegram user ID and StaffId.

Staff routes: list, approve and reject for Customer Service and admin; list and unlink accounts from the
customer page for the same roles.

**Telegram.** A new request posts a message to the staff group: channel, chat name, last four digits of the number,
and the matching customers' codes. Full details stay in the staff app, one tap away.

- One matching customer: buttons "Called, approve", "Known from chat, approve", "Reject". The button records how
  staff checked. Approve asks once more, then runs the same operation as the staff app.
- No match or several: "Open in staff app" and "Reject" only, because a customer has to be chosen.
- The press goes to this API, which checks Telegram's webhook secret and the staff group, turns the presser's
  Telegram ID into a staff member, and applies the same permission as the staff app. Someone not registered, or
  without the role, is refused. Each approver's Telegram ID is registered once by an admin.
- The message is then edited to show who decided and when, and its buttons disappear. A request already decided
  cannot be decided again from either place.
- Telegram allows one webhook per bot, so this uses a bot whose webhook is free, or a new one.

### Chat bot

The model decides only that the customer wants to link, and reads the phone number from their message.
Code checks the number, builds the confirmation, and calls the API with the room's own user ID. The LINE
webhook must start accepting button presses (postbacks); today it accepts text only. The bot's instructions
currently forbid asking for personal data and need one narrow exception for this.

### Deep links

LIFF links open a page directly: `?view=orders`, `?view=booking`, `?view=profile`. They carry no identity,
so a forwarded link shows the person who opens it their own data. An unlinked visitor sees the
registration or link form.

The LINE Worker can use plain LIFF deep links. For a customer outside LINE, the Worker can request a magic link for
the room. The URL opens `CUSTOMER_APP_URL` with `#magicCode=<code>`. The fragment stays in the browser and the
client waits for the customer to press its sign-in button before posting the code. Opening the link for a preview
does not use it. A URL is a bearer credential until it expires or is exchanged.

## Phases

Each phase ships alone, and the old path stays until the new one is proven.

1. **Sign-in, and everything the customer reads.** Identity backfill, customer gate, notices, then registration,
   booking, profile, appointments, orders, photos and invoices switched in one release. Orders and invoices stay
   stored in the sheets; only the path changes.
   At the same release:
   - Opening data by `?custId=`, `?orders` or `?photos` without sign-in ends (owner, 2027-01-02). Closing the
     pages alone would protect nothing while `/api/gviz` still answers, so `/api/gviz` and
     `/api/appscript-invoice` are removed too. This is why all reads move in this phase.
   - `/api/write` is removed, and both create and update are switched off in the customer and appointment Apps
     Scripts. They ignore the database locks, and the sheet copy overwrites their updates. Two Python managers can
     still call them; move or retire those first.
   - One last sheet import runs, then the backfill runs again on what it brought in.
   - Payment slips keep their present processing, but `/api/verify-slip` and `/api/sync-invoice-view` first ask this
     API whether the caller may act on that invoice: a linked owner, or a valid invoice link.
   - Old links still lead somewhere: `?orders`, `?photos`, `?gallery` and `?custId` open the matching page after
     sign-in and ignore any customer ID in the link. Outside LINE they show "Open in LINE". The real rich menu
     links are checked before release.
   Required before release: both stores set to Supabase, the API's database user able to use the identity tables,
   and the Storage rules checked.
2. **Payment slips.** The server uploads the proof, calls SlipOK and writes Payments through the existing repository. A slip that fails verification is kept as pending for staff. Only verified payments change the balance. Identical bytes for the same invoice reuse the existing payment, and a previously verified transfer cannot count again on another invoice. Switch the LINE app to these routes before removing its former `/api/verify-slip` and `/api/sync-invoice-view` endpoints.
3. **Linking.** The server includes the request SQL, staff APIs, Telegram buttons and Worker endpoint. Apply the SQL and grant the API role access for rollout. Then connect the staff screen, LINE app form and chatbot Worker.
4. **Bot links and Messenger.** The server issues links for verified rooms with either Worker secret. A code is
   valid for ten minutes and can be exchanged once. The database stores its hash and the identity's binding version,
   so unlinking cancels the code and the resulting session. The customer has a one-day session on the linked routes,
   with profile edits unavailable. Wire the Worker and the browser sign-in button before release.

Registering from an ordinary browser without LINE ends in phase 1. Staff register those customers.

The `portal` routes answer the same questions by customer ID with no sign-in. The owner kept them open earlier on
2027-01-02. Closing `?custId=` protects the data only if they close in the same release: owner decision 3.

The five-minute sheet copy and `CustomerIDMapping` stay until the Python scripts stop using the sheets.

## Backfill

A LINE ID in `Customers.Line` is a candidate, not proof, because the old app let anyone who knew a phone number
attach their LINE account. Of the 74:

- 55 are unchanged legacy registration bindings: the row was created through the LINE app with the ID in it and
  not updated since. The old app never verified that ID, so this is a record of origin, not proof. Whether to
  accept this fixed set is owner decision 5. If accepted, the method is recorded as carried over, unverified.
- 19 were changed later or have no recorded source. Staff look at this list once before phase 1 and confirm or
  reject each. Unconfirmed ones use the link request.

The second backfill at cutover accepts nothing automatically: new bindings from the last import go to staff.

Two LINE identities already exist as pending and are upgraded only if they name the same customer; conflicts
go to staff.
Side effect: the chatbot treats a verified identity as a known customer and may use that customer's approved
profile and notes. Check that on the owner's account first.

## Checks before each release

- Every customer route: own data works; another customer's ID, a staff token, an expired session and an
  unlinked account are refused.
- A customer's Firebase sign-in is refused by every staff route and by Storage.
- A LIFF token issued to a different LINE channel is refused.
- Live writes use the test customer `cbcc555a` only, with a second LINE account linked to it.

## Owner decisions

1. **Invoice links already sent in chat** open by invoice number with no sign-in, and most customers are not
   linked yet. Proposed: invoices issued before phase 1 is released keep working by number, to view and to send a slip for
   that invoice only. Later invoices need a link with an unguessable code, or sign-in.
2. **Who may approve link requests.** Proposed: Customer Service and admin.
3. **The `portal` routes.** Proposed: close them in the phase 1 release. No caller was found in the code.
4. **Secrets** the owner enters in Vercel: Telegram bot, LINE message token, Telegram webhook secret, Worker key.
5. **The 55 legacy LINE bindings.** Proposed: accept them, so these customers keep using the app without
   interruption. The risk is that a false ID typed in at registration would see that one customer's data, which
   the old app already allows. The alternative is that staff confirm all 74.

## Server configuration

| Variable | Purpose |
| --- | --- |
| `FIREBASE_PROJECT_ID` | Staff and customer Firebase token issuer and audience. |
| `GOOGLE_SERVICE_ACCOUNT_KEY` | Existing base64 service account JSON. Uses the same Firebase project for custom-token signing and authenticates Sheets writes. |
| `LINE_LOGIN_CHANNEL_ID` | LINE Login channel accepted by token exchange. |
| `LINE_MESSAGING_ACCESS_TOKEN` | Messaging API token for the welcome push from `@990pnufi`. |
| `CUSTOMER_TELEGRAM_BOT_TOKEN` | Telegram bot used for registration and appointment notices. |
| `CUSTOMER_TELEGRAM_CHAT_IDS` | Comma-separated staff chat destinations. |
| `CUSTOMER_APP_URL` | HTTPS LINE app base for invoice links and magic links. |
| `INVOICE_LINK_SECRET` | Server-only HMAC secret with at least 32 bytes. |
| `INVOICE_LINK_LEGACY_CUTOFF` | Bangkok calendar date in `YYYY-MM-DD`. Only earlier issue dates permit plain invoice numbers. |
| `SUPABASE_DB_URL` | Existing private Postgres connection URL for the API and backfill. |
| `SUPABASE_DB_CA` | Existing trusted CA for that Postgres connection. |
| `CUSTOMERS_STORE`, `APPOINTMENTS_STORE` | Set both to `supabase` before cutover. |
| `CUSTOMERS_SPREADSHEET_ID` | Customers workbook containing the CustomerIDMapping label sheet. |
| `ORDERS_SPREADSHEET_ID` | Workbook for orders, line items and laundry photos. |
| `INVOICES_SPREADSHEET_ID` | Workbook for invoice headers, lines and payments. |
| `FIREBASE_STORAGE_BUCKET` | Optional override for slip storage. Defaults to `<FIREBASE_PROJECT_ID>.firebasestorage.app`. Grant the existing service account Storage Object Creator (`roles/storage.objectCreator`) on that bucket. |
| `SLIPOK_API_KEY` | SlipOK branch API key. |
| `SLIPOK_ENDPOINT_URL` | SlipOK HTTPS branch endpoint at `https://api.slipok.com/api/line/apikey/<branch>`. |
| `CUSTOMER_BOT_SECRET_LINE` | Worker secret for LINE account `@990pnufi`. |
| `CUSTOMER_BOT_SECRET_MESSENGER` | A distinct Worker secret for Messenger page `109833955121098`. |
| `TELEGRAM_WEBHOOK_SECRET` | Telegram webhook secret for the approval bot. |
| `CUSTOMER_APPROVAL_TELEGRAM_BOT_TOKEN` | Bot token for approvals. The registration bot can also be used if its webhook is available. |
| `CUSTOMER_APPROVAL_TELEGRAM_CHAT_ID` | Single staff group for notices and button presses. |
| `CUSTOMER_APPROVAL_STAFF_URL` | Optional HTTPS staff app base. Defaults to `https://staff.magicwash-laundry.com`. Telegram links to `/#/customer-link-requests?request=<uuid>`. |
| `CUSTOMER_MESSENGER_PAGE_ACCESS_TOKEN` | Page token for best-effort Messenger approval notifications when Messenger is enabled. |
| `CUSTOMER_IDENTITY_MIGRATIONS_DIR` | Optional local integration-test input for the six migration files. |

Before release, grant the API's Postgres role the access listed on the feature page and verify
it with the deployed role. Check that Firebase Storage denies customer subjects access to staff
photos. Switch the LINE app to these contracts, including the invoiceKey URL parameter and
the payment slip endpoints. Complete the last import, the backfill
review, the older API and Apps Script cutover, and the LINE rich menu checks in Phase 1.
