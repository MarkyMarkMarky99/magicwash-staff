# Staff registration and management

A Google account that is not on the `Staff` allow-list registers itself, then waits for an admin to approve it. Admins approve and maintain staff from a list. There is no self-edit after registration: only admins change a staff row.

Backend contract: `contracts/staff/staff-api.schema.ts`. Routes: `GET /api/staff/me`, `POST /api/staff`, authenticated `GET /api/staff`, and admin-only `GET /api/staff/:staffId`, `PATCH /api/staff/:staffId`. The authenticated list returns employee and device profiles, including pending and inactive rows. Invalid or missing authentication returns 401. The app prefetches the roster and directory at startup. All staff GETs bypass the response cache (`/api/staff` is in `NEVER_CACHE`), so an approval is visible on the next read.

## Departments and directory

Staff API responses include a `departments` array using the JobTicket department enum. The Staff
sheet stores it in the optional `Departments` column after `StartDate` (column J). Reads split
cells on commas, trim whitespace, discard unknown values, and return unique values in enum
order. A blank cell or missing column returns `[]`.

Admins can set departments with `PATCH /api/staff/:staffId`. The request accepts only exact enum
values and stores unique values in enum order, joined by a comma and space (for example,
`Washing, Ironing`). An empty array clears the cell. A PATCH that supplies departments before
the column exists returns 409 before writing any fields. Registration starts with `departments: []`.

`GET /api/staff/directory` is available to signed-in staff of any role, the AI service key, and
authenticated secretaries. It returns `{ staffId, name, role, active, departments }` for roster
members. Staff and secretaries also receive active and inactive assistants for audit history.
The literal AI directory supplies assignment recipients and excludes assistants.

## Login states

`auth.store.ts` drives them; `LoginPage.vue` renders them. See `docs/architecture/frontend/project-structure.md` for the sequence.

- `GET /api/auth/me` succeeds: `signedIn`; the response includes `staffId`. The login reader reads A:J. The server records the authenticated session StaffId for writes; shared devices use the scanned operator. Client actor fields and `?by=` cannot select the server actor.
- 403 then `GET /api/staff/me` returns 404: `unregistered`. Signing in navigates (replace) to `/staff/register`. Opening `/login` while still unregistered shows a register button and a logout button instead of redirecting, so Back from the form cannot loop.
- 403 then a row with `role = null` or `active = false`: `pending`. The login page shows "ลงทะเบียนแล้ว รอผู้ดูแลอนุมัติ" and a logout button. A pending user is never `signedIn`.
- 403 then a row that is active with a role: contradictory, treated as an error and signed out.
- 401 or any other error: error on the login page and sign-out, as before.

## Routes

- `/staff` (`staff-list`): staff list for every signed-in staff member.
- `/staff/register` (`staff-register`): self-registration, same `StaffFormPage.vue` as edit.
- `/staff/:staffId/edit` (`staff-edit`): admin edit; `meta.parent` is `staff-list`.

Route names and builders live in `src/shared/navigation/form-routes.ts`.

## Form

`StaffFormPage.vue` is one page for both modes, chosen by the presence of `staffId`. It is excluded from `KeepAlive` by name.

- Email is a read-only display in both modes: the signed-in Google email on create, the row's email on edit.
- Name, phone, and address are editable in both modes. Phone is a `tel` input holding text, so a leading zero survives.
- Staff ID is shown read-only on edit only.
- Role, Departments, position, start date, and active are shown on edit only. Departments is a multi-select (`FormOptionGrid` with `multiple`) of the JobTicket departments, labelled Tagging, Washing, Dry cleaning, Ironing, Packing and Delivery; it sends `departments` only when the selection changed. A 409 on a save that includes departments (the sheet column is missing) shows the server message inline. Role starts unselected for a pending row, and an unset role is never sent.
- Create posts name, phone, and address as validated by `registerStaffBodySchema`; the server takes the email from the Google token. On success the store enters `pending` and the page replaces itself with `/login`.
- Edit sends only changed fields to `PATCH`. Submit stays disabled until something changed and the payload passes `updateStaffBodySchema`.
- An admin editing their own row cannot change role or active (the backend answers 409), so those controls are disabled for that row.
- A create 409 means the account is already registered: the store re-checks the session, which lands on the pending state.

## Access

Every signed-in staff member (`status = signedIn`, any role) sees the nav entry, the list, and every staff profile. Only an admin (`status = signedIn` and `staff.role = admin`) sees the Edit link and the edit form, including for their own row. The list page replaces itself with `/` for anyone not signed in once the session check settles; the edit page does so for non-admins. A pending row opens the edit form for admins and the profile for others; the backend independently answers 403 for admin-only detail and edit requests.

## List

`StaffListPage.vue` is the daily staff ranking and follows the list page pattern. A `DateTabs` strip picks the Bangkok day (today first). It fetches the whole staff collection from `GET /api/staff` (no paging, no cap) through `src/data/staff/staff.store.ts` and the day's rows from `GET /api/work-transactions?from=day&to=day`, and re-reads scores every time the page is activated. It loads staff on page entry only when the store is not loaded; pull-to-refresh reloads both staff and scores. Changing the day re-reads the scores. There are no status tabs: every row is listed. `rankDay` in `src/features/staff/utils/staff-performance.ts` scores each member with the profile's day summary (points are the profile's standard minutes, labelled pts), sorts by points, gives tied points the same rank, and keeps members without points at the end in name order, unranked. Ranks 1–3 show a gold, silver or bronze medal icon; later ranks show the number. Each row shows points, a bar against the day's top score, and jobs. All text on the page is English; the signed-in member's row is tinted and marked "You". Pending rows carry a "Pending" badge and a warning background, and disabled rows "Disabled"; approved active rows have no badge. For admins, tapping a pending row opens the edit form, where they approve it; tapping any other row opens the staff profile. Non-admins open the staff profile for every row (`docs/features/staff/profile.md`).

## Shared devices and cards

Approved roles are `admin`, `staff`, `intake`, `customer_service`, `delivery`, and `device`.
Employee roles are `staff`, `intake`, `customer_service`, and `delivery`.
The edit form offers Admin, Staff, Intake, Customer Service, and Delivery. The device option
appears only when editing an existing device row. A device row belongs to a shared shop Google account.

The card code is `MWS-<StaffId>`, derived from the StaffId, not stored, and never reissued. A lost card is reprinted with the same code. The login reader reads A:J.

See [Shared shop device and staff card operator](shared-device.md) for scanning, expiry, and server authorization.

## Secretary administration

Admins read `GET /api/staff/secretary/:staffId` and write
`PATCH /api/staff/secretary/:staffId` with exactly `{ active: boolean }`.
Both return the normal success envelope containing
`{ staffId, assistantId: "AI-<staffId>", exists: boolean, active: boolean }`.
Here `staffId` is the owner, never the assistant. The routes use Firebase identity auth and
require an admin; staff, device, legacy service-key and secretary-key callers cannot manage rows.

An owner must be exactly one active human `admin` or `staff` row, excluding legacy `AI`.
A missing owner returns 404; an inactive/ineligible owner, duplicate owner/secretary StaffId,
secretary ID occupied by another role, or placeholder email collision returns 409.
Invalid PATCH bodies return 422. Checks happen before writes, including for reads and disables.

Enabling appends a missing row with StaffId `AI-<staffId>`, Role `assistant`, Active TRUE,
Name `เลขาของ <owner name>` and Email `secretary+<staffId>@example.invalid`.
Other existing columns are blank. Re-enabling changes only the existing assistant's Active cell;
its name, email and history stay intact. Disabling sets only that cell FALSE and never deletes.
Disabling a missing secretary returns `exists: false, active: false` without appending.
The owner's row is never written, including when an admin manages their own secretary.
Writes use the existing authenticated, header-resolved Staff persistence path with RAW input.
The canonical Staff registry has no audit columns; none are added. Successful changes invalidate
the login allowlist cache. Sheets has no atomic uniqueness constraint: concurrent enable requests
across instances can race on append; later reads/writes reject duplicate IDs for repair.

The preloaded directory supplies secretary eligibility. Staff store actions update its assistant
state after successful reads/writes; assistants stay outside the employee roster. Failed directory
reloads clear eligibility, and duplicate directory IDs cannot enable the agent-list gate.

### Enable Secretaries in bulk

From the repo root, use `.env.local` with `STAFF_SPREADSHEET_ID` and `GOOGLE_SERVICE_ACCOUNT_KEY`.
Preview the actions first, then add `--apply` to use the same write path as the Staff profile toggle.

```sh
npx tsx --env-file=.env.local scripts/enable-secretary-all.ts
npx tsx --env-file=.env.local scripts/enable-secretary-all.ts --apply
```

The script reports creates, reactivations, already-enabled Secretaries, skipped conflicts, and write
failures. Writes affect only `AI-<StaffId>` assistant rows. Each apply operation rechecks the live
Staff rows before writing, subject to the same Sheets concurrency limits as the profile toggle.
