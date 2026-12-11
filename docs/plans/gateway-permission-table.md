# Role permission table at the API gateway — rollout plan

Status: step 3 parts A+B implemented on feat/permission-enforcement; not deployed

## Owner decisions (2026-12-07)

- Rights come from the role only. Department is not a permission; it only scopes work (below).
- Roles: `admin` (everything, never checked against the table), `staff` (lowest), `intake`,
  `customer_service`, `delivery`, and `billing`. One person = one role. The owner assigns roles in the Staff sheet.
- Higher roles include everything `staff` has. Exception (2026-12-11): `billing` reads every route any
  employee role reads, but gets none of `staff`'s writes.
- No shared device. Every person signs in as themselves. The `device` role, the operator card
  (`X-Operator-Id`) and the shared-device screens are retired.
- The webapp knows only Staff accounts. A Staff account may sign in with Google or with an API key
  (service account). Who holds the key — a person's script or an AI — is not the webapp's concern.
- The backend has no "human approved this" check; the table is the control.
- Enforce immediately on release (no log-only period).
- Table source: artifact "Magicwash permissions by role", db doc `permissions/v4` version 16 (2026-12-08: owner opened `GET /staff` and `GET /staff/:id` to every role; stock-take stays admin-only; 2026-12-11: owner granted `POST /package-transactions` to Customer Service and `PATCH /work-orders/:id` to Intake; 2026-12-11 v14: new read-only role Billing (see [billing-agent-invoice-writes.md](billing-agent-invoice-writes.md)) and `GET /invoice-items` for Customer Service and Billing; v15: Billing reads every route any employee role reads; v16: Billing creates, edits and deletes `/invoice-drafts`, approve is admin-only)
  (slug b7242a99-9f17-4cf6-975e-632e007f14df). The implementation commits the exact export of that
  version plus a small mapping from its labels (e.g. `POST /stock-takes/:id (preview/finish/...)`,
  intake paths) to the concrete handler paths and role values; the artifact is never read at runtime.
  A test asserts the mapped grants include: delivery appointment create/edit, packer bag confirm, and
  the reads stock-take scanning needs. Any mismatch is reported to the owner before release.

## API key sign-in for Staff accounts

- Every Staff account has one service-account key (permanent until reset). The webapp stores only
  `sha256(key)` per StaffId in a `Credentials` sheet tab (owner decision 2026-12-08), never the key.
  The same key is used two ways: a person opens it as a QR on their own phone ("My QR" page, signed in)
  and scans it at the login page, which signs that browser in as them; a program or AI sends it in
  header `x-api-key`. Issuing (the "My QR" page's button, needs the person signed in with Google):
  the backend generates a random 32-byte key, writes its SHA-256 into that StaffId's `Credentials`
  row (replacing the old hash, so the old key stops working at once), and returns the key once. The
  phone keeps it in browser storage and shows it as the QR. The server can never show a key again;
  a lost key (cleared site data, new phone) is fixed by issuing a new one. Admin can issue for any row
  (how an AI account gets its key: admin copies it into that program's `.env`). A request with header `x-api-key` resolves to that Staff row and is then
  treated exactly like a Google sign-in of the same row (role, departments, table, scoping): the
  gateway fills the same actor and `email` (from the row) that a Google session gets, so `/staff/me`
  and admin Staff operations work with either credential. A request carrying both credentials, or an
  invalid key, is rejected.
  Unknown key, inactive row or missing row → 401/403. Issue, reset or revoke = write the Credentials row; no redeploy.
- Existing AI-specific code in the webapp is retired at step 3: `AI_SERVICE_KEY` / `x-service-key`, its
  route allowlist in `api-gateway.ts`, `staffId === 'AI'` special cases (appointments routes,
  job-ticket complete/reopen), and the `AI` Staff row's special meaning. Callers switch to Staff API
  keys inside the step 3 cutover (see Release order).
- Secretaries are ordinary Staff accounts with API keys (owner decision 2026-12-07):
  - every employee gets one; the existing `AI-<ownerStaffId>` rows are kept and converted;
  - role: `staff` with the same departments as the employee; for an admin employee, `customer_service`;
  - the account acts as itself. Day-off booking for the employee and ticket work credited to the
    employee are no longer done through the Secretary (the employee books in the app; Secretary work
    is recorded and scored as the Secretary account);
  - keeping a Secretary's departments in line with its employee is done in the Staff sheet like any
    other row.
- Secretary-specific webapp code retired at step 3: `SECRETARY_PROXY_KEY` / `x-secretary-key` /
  `x-assistant-id`, `resolveSecretary` and `onBehalfOf`, `secretary-policy.ts`, the `assistant` role,
  `GET /staff/:id/secretary-status`, `/staff/secretary/:staffId` and its settings UI, and the
  `onBehalfOf` branches in attendance, job tickets, appointments and work orders.

## Existing callers outside the webapp (rollout check, not design)

Every caller of today's shared keys moves to a Staff API key and is exercised against the enforcing
build before production traffic switches. Expected results with the owner's table:

| Caller (MagicwashAI) | Staff account role / departments | Keep | Retire |
|---|---|---|---|
| Laundry-item classifier | intake | read work orders, submit work orders, `PATCH /laundry-items/:id` | — |
| Appointments scripts | customer_service | appointment create/edit/complete, customer and order reads, `GET /job-tickets`, `PATCH /work-orders/:id` (complete, due date) | — |
| Washing / Ironing scripts | staff + that department | department work, start/advance/complete in own department | `reopen` |
| Team-agent reads | staff | `GET /staff/directory`, job tickets, work transactions | `secretary-status` |
| Secretary of a non-admin employee | staff + employee's departments | reads the staff role allows, own-department ticket work, own day off | `reopen`, day off for the employee, appointment writes, customer/order reads |
| Secretary of an admin employee | customer_service | smoke tests: find customer, open orders, list/get appointment, create, reschedule, cancel, complete appointment, link orders | `reopen`, day off for the employee |

In scope on the MagicwashAI side (only what the cutover needs): accept the new role values in its
appointment, push and Secretary entry points; its own employee→Secretary-account mapping replacing
`secretary-status`; remove the retired operations from its clients; completion retry (below).

## Retirement checklist (step 3)

- Device: `/auth/card`, operator store, `X-Operator-Id` injection in `firebase-auth.ts`, operator
  branch in the gateway, shared-device screens, `device` role. The inactive device row is kept during
  the rollback window.
- AI key: `x-service-key` verification and allowlist in `api-gateway.ts`, `staffId === 'AI'` checks
  (appointments, job tickets), the literal `AI` filter in the staff directory. The legacy `AI` row is
  deactivated after its callers move; its ID stays in historical records.
- Secretary webapp API proxy: retire `x-secretary-key` and `x-assistant-id` authentication,
  `secretary-policy.ts`, `resolveSecretary`, `onBehalfOf` branches in attendance, job tickets,
  appointments and work orders, the attendance assistant filter, the `assistant` role,
  `/staff/secretary/:staffId` settings routes, client and UI, `secretary-status`, and
  `scripts/enable-secretary-all.ts`. Keep [Secretary chat](../features/agents/agent-chat.md#secretary-chat),
  its existing redirects and admin profile link. The browser authenticates directly with
  MagicwashAI using the employee's Firebase token. Unread polling uses the chat role and viewer,
  independent of `hasActiveSecretary`.

## Role values

- Staff sheet `Role` column, lowercase: `admin`, `staff`, `intake`, `customer_service`, `delivery`, `billing`.
  `device` and `assistant` are removed.
- `isEmployeeRole(role)` = staff | intake | customer_service | delivery | billing. Every check that means
  "an employee" uses it; checks that mean "lowest role" stay literal. The PR lists every site. Known
  sites: webapp `contracts/staff/staff-api.schema.ts`, `contracts/auth/auth-api.schema.ts`,
  `server/modules/auth/auth.module.ts`, `server/shared/auth/staff-list.ts`,
  `server/modules/staff/staff.service.ts`, `server/modules/attendance/attendance.service.ts`,
  `contracts/ai-gateway/direct-chat-api.schema.ts`, `shared/ai-gateway/tasks/team-agent.ts`,
  `src/data/auth/auth.store.ts`, `src/data/direct-chat/direct-chat.store.ts`, `src/features/agents/**`,
  `src/features/staff/**`, `src/app/composables/useAgentsUnread.ts`; MagicwashAI
  `src/direct-chat/access.js`, `src/team-agents/{secretary-status,access,push,assignments}.js`.
- `StaffMember` gains `departments`. `staff-list.ts` reads `A:J` (Departments is column J) and reuses
  the Staff service's department parsing. A blank list means no department-scoped writes.

## Permission table

- `shared/permissions/permission-table.ts` (static data + pure matcher for server and frontend):
  `[{ method, path, roles }]`; `:id`-style wildcards; a literal segment beats a wildcard. Rows use the
  concrete paths handlers serve (e.g. `/attendance/day-off`, `/job-tickets/complete-order`,
  stock-take `scans` separate from its admin actions). `/bag-tag-prints` is dropped (no route).
- `can(role, method, path)`: admin → true; else the matching row must list the role. No row → 403.
- Insertion point: in `dispatch`, after actor resolution and handler selection, immediately before
  `handler.handleRequest`.
- Applies to every authenticated Staff account (Google or API key).
- Not applied to: public modules (`portal`, `delivery-tracking`), identity-only calls
  by a verified Firebase caller without an active Staff row (`GET /staff/me`, `POST /staff`), the
  session endpoint `GET /auth/me` for any authenticated caller (Google or API key; a Google user
  without an active row still gets the 403 that starts onboarding), and the exact valid printer-key
  request `GET /invoices/:id` (unchanged).
- Module gates stay (`requireAdmin`). Wash queue: closed for every non-admin role.
- Coverage: every concrete route is a table row or a listed exemption.

## Department scoping (in modules)

- Admin bypasses every department check.
- `PATCH /job-tickets/:id`: allowed only if the persisted ticket's department is in the actor's
  departments.
- `start-order`, `advance`, `complete-order(s)`: the requested `department` must be in the actor's
  departments; existing row-belongs-to-department checks stay. Route-plan side effects on other steps
  are allowed (workflow). The current admin/AI/Secretary-only 403 on `complete-order(s)` is removed;
  the table decides. `reopen` stays admin-only.
- `POST /packaging-bags/confirm`, `POST /bag-items`: non-admin must have `Packaging`. Confirm's side
  effects (Packaging tickets, Logistics work, tag print) are part of the permitted action.
- Weight photo `POST /order-images` (WEIGHT creates tickets, prints a tag): `intake` + admin.
- Delivery appointment completion closes linked orders and their open tickets in any department; that
  cascade is authorized by the appointment edit. `delivery` has full appointment create/edit.
  Completing a work order directly (`PATCH /work-orders/:id`) closes its tickets in every department;
  authorized wherever the table grants that edit.
- Partial cascade failure is reported to every caller:
  appointment completion and direct work-order completion return an error naming the orders not
  closed, and a retry of the same completion finishes them (test: appointment and one order already
  complete). Callers retry by re-issuing completion on an already-completed appointment or order (the
  server then closes any still-open linked order or ticket): MagicwashAI Secretary preflights,
  `complete-order.mjs` and `complete-appointment.mjs --retry` allow it instead of stopping at
  `COMPLETED` or rejecting open linked orders; the appointment card offers "finish closing" on every
  completed delivery appointment. Both failure cases — linked order still open, and order completed
  with tickets still open — are tested through each client.
- Points (unchanged): `start-order` earns none; eligible completions through `advance` and packaging
  confirm earn points; the weight photo has its own scoring side effect; bulk `complete-order(s)`
  earns none. Tests check every scoring path is attributed to the acting Staff ID (a Secretary's own).
- `POST /bag-items`: besides Packaging membership, the bag/order/garment association is validated
  against persisted rows, as packaging confirm already does.

## Frontend

- Startup preloads (customers, staff, price list in `App.vue`) load only when the role can read them.
- The staff store is split: directory data (names, recipients) loads on its own and succeeds without
  the full roster; the full roster is separate. Attendance, the direct-chat picker
  (`AgentListPage.vue`) and garment detail use the directory part.
- The appointment preload and badge are gated like the other startup reads. Direct links and action
  buttons are gated, not only menus; the department page's bulk-completion button uses `can()`
  instead of a hard-coded admin check.
- The persistent browser cache version is bumped at release, and Staff-scoped cached data is cleared
  on sign-in identity or role change.
- Secretary settings screens are removed; Secretary rows are managed on the Staff admin page.
- Department work page shows customer labels only when the role can read customers.
- Menus, route guards and action buttons use `can()` from the shared table, from route metadata.
- Shared-device screens and operator-card code are removed.
- Staff edit page offers the five role values.

## Release order

No Staff API key is usable on a build without enforcement.

1. Compatibility release (webapp + MagicwashAI), no enforcement, no behavior change. Contents: new role
   values accepted everywhere above; `departments` on `StaffMember`; `A:J` read; MagicwashAI
   completion retries. (MagicwashAI's own Secretary mapping lands in step 3: it reads converted rows,
   which the directory excludes while they are still `assistant`.) Staff API key sign-in is not in this build. Verify with a
   test row per new role (sign in, direct chat, push, day off).
2. People preparation (no traffic impact): staff finish queued stock-take scans and confirm they can
   sign in and scan personally; the owner assigns roles and departments to people (not Secretary rows,
   not the device row). Wait out caches and check each person's effective role and departments.
3. Enforcement cutover:
   - before the window: the enforcing build (table, department scoping, frontend gating, Staff API key
     sign-in, the retirement checklist) runs on a preview whose Staff sheet is a copy (env override)
     containing converted Secretary rows of both roles; every row of the caller matrix is exercised
     there with test keys. Every write in the matrix targets the KLX test customer (its orders,
     appointments, tickets and garments) prepared beforehand; nothing else is written;
   - window opens (MagicwashAI and Secretary traffic paused): a resumable script converts or creates
     each live Secretary row (IDs preserved), sets role and departments, and re-reads every row; the
     device row and legacy `AI` row are deactivated; final keys are issued into the Production `Credentials` tab;
   - the enforcing build is deployed to Production without domain assignment; after the Staff cache
     refreshes, real key identities are verified on that deployment URL with read-only calls, plus
     writes only on KLX;
   - that exact deployment is promoted to the domain; MagicwashAI callers switch to their keys;
     traffic resumes;
   - rollback: Vercel instant rollback to the step 1 deployment. It has no API-key sign-in, so people
     keep working and MagicwashAI stays paused until a fix is promoted (the window is not reopened);
   - after the rollback window, `AI_SERVICE_KEY` and `SECRETARY_PROXY_KEY` are deleted.

## Verification

- Unit: `can()` (admin, staff-only, inherited, no row, literal beats wildcard), department scoping,
  `isEmployeeRole`, API key resolution (valid, unknown, inactive row) behaving the same as Google
  sign-in of that row.
- Gateway matrix over a static inventory of concrete (method, path) pairs: allowed/denied per role,
  for Google and API-key sign-in of the same row, each exemption, onboarding calls, and coverage.
- Department scoping tests: persisted PATCH, start/advance/complete per department, admin bypass,
  packaging confirm and bag items, delivery-appointment cascade across departments, partial cascade
  failure then a retry that completes the rest.
- Secretary dry-run before step 3: every MagicwashAI Secretary operation, with a converted `staff`
  Secretary key and a `customer_service` Secretary key, against the pinned table. Day-off booking stays dry-run
  only (Attendance has no KLX fixture).
- `npm run typecheck:api`, `npm run typecheck:web`, `vite build`, backend tests.
- After step 3, real browser per role in production (writes on KLX only): staff ticket work without
  customer pages, intake create order, customer_service appointment, delivery completes a delivery
  appointment and the linked order closes, a packer confirms a bag, a non-admin starts a direct chat.
  No production stock-take test (a session freezes shop writes).
- After step 3: one API-key Staff account per non-admin role does one allowed read, one allowed write
  (KLX) and one denied write.

## Out of scope

- Billing assistant pending invoices ([billing-agent-invoice-writes.md](billing-agent-invoice-writes.md)).
- MagicwashAI changes beyond those listed under "Existing callers outside the webapp".
