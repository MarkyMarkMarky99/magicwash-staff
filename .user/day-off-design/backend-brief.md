Do NOT spawn subagents or delegate. Do this task yourself, alone. Do not commit.

# Task: build the Attendance backend (phase 1)

Spec: `docs/plans/staff-attendance.md` (sections "Sheet `Attendance`", "Day-off rules", "Phase 1").
Read it first; it is the source of truth. The sheet already exists: tab `Attendance` in the Staff
spreadsheet (`STAFF_SPREADSHEET_ID`), header row A-K exactly
`id | staff_id | work_date | status | notes | created_at | created_by | updated_at | updated_by | deleted_at | deleted_by`,
grid exactly 11 columns. The Staff spreadsheet is Restricted: read it through the authenticated
Sheets API like the existing Staff reader does, never GViz. Find how the Staff sheet is read today
and use the same read path.

Scope: backend only (`server/`, `contracts/`, `server/api/route-registry.ts`, backend tests). Do NOT
touch `src/`. A separate worker builds the UI at the same time.

Mirror existing modules: `server/sheets/LaundryItems/` (contract with created/updated/deleted
audit columns, `audit.onAppend` / `audit.onUpdate`) and `server/modules/bag-items/` (module layout,
service, routes). Follow `docs/architecture/backend/*.md` and `docs/conventions/contracts/*.md`.
Backend relative imports need explicit `.js` extensions.

## Endpoints

```
GET    /attendance?week=yyyy-MM-dd   active rows of that Monday-Sunday week (any day in the week accepted), all statuses   any signed-in role
POST   /attendance/day-off           { workDate }  book DAY_OFF for the acting staff                                staff and admin
POST   /attendance                   { staffId, workDate, status, notes? }                                           admin only
PATCH  /attendance/:id               { workDate?, status?, notes? }                                                  admin only
DELETE /attendance/:id               soft delete: set deleted_at / deleted_by                                        admin only
```

API row (camelCase): `id, staffId, workDate, status ('DAY_OFF'|'LEAVE'|'ABSENT'), notes (string|null),
createdAt, createdBy, updatedAt (string|null), updatedBy (string|null)`. Deleted rows are never
returned. Use the response envelope the existing modules use.

## Rules (enforced in the service, on create AND update; ignore deleted rows)

- Max 1 active DAY_OFF per work_date.
- Max 1 active DAY_OFF per staff per Monday-Sunday week (Asia/Bangkok).
- Max 1 active row (any status) per staff per work_date.
- `POST /attendance/day-off` only: workDate must be tomorrow .. today+14 (Bangkok). Admin endpoints
  accept any date, past included.
- PATCH re-checks the rules excluding the row itself. `staffId` is not patchable.
- A failed rule returns 409 with a clear message naming the reason (e.g. who already has that day).
- Out-of-window and bad input: 400. Non-admin on admin endpoints: 403. Unknown or deleted id: 404.
- The actor (`created_by`, `updated_by`, `deleted_by`) is the resolved StaffId of the acting user,
  including the scanned operator on the shared device — reuse the existing actor resolution
  (`docs/features/staff/shared-device.md`). Timestamps via the existing Bangkok formatter.
- No locking or race protection (decided in the plan).

## Tests

Backend unit tests per the plan's Tests line: every rule on create and on update, staff hitting admin
endpoints rejected, staff window vs admin past date, admin cancel then rebook, update into an
occupied day, week boundary Sunday vs Monday.

## Verify

Run `npm run typecheck:api` and the backend test command from `docs/conventions/verification.md`.
Keep existing line endings; do not rewrite whole files. Report: files changed, commands run with
results, anything not done.
