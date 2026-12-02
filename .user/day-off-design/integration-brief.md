Do NOT spawn subagents or delegate. Do this task yourself, alone. Do not commit.

# Task: wire the day-off page to the real Attendance API

Already built (uncommitted, in the working tree):
- Backend: `contracts/attendance/attendance-api.schema.ts`, `server/modules/attendance/`,
  `server/sheets/Attendance/`. Endpoints: `GET /attendance?week=yyyy-MM-dd` (Mon-Sun week rows),
  `POST /attendance/day-off { workDate }` (409 on conflict, 400 outside tomorrow..+14).
- UI: `src/features/attendance/`. All data comes from ONE mock file,
  `src/features/attendance/composables/useAttendanceSource.ts` (marked `// MOCK DATA SOURCE`).
  Keep its exported `AttendanceSource` interface; the page and components must not need changes.

Do not change backend files or the UI components/pages except where a type import must change.

## Do

1. Add `src/data/attendance/` (service + whatever store/composable shape the docs require) following
   `docs/architecture/frontend/feature-structure.md` and `docs/conventions/contracts/*.md`, mirroring
   an existing `src/data/<x>/` module that calls the API (look at how staff or wash-queue do it,
   including the API client and error type the app already uses).
2. Replace the mock in `useAttendanceSource.ts` with the real source:
   - `today`: Bangkok today via the existing shared Bangkok date helper.
   - `rows`: the three visible weeks (this Monday, +7, +14) — fetch the three weeks with GET
     `/attendance?week=` and merge. Show `loading` / `error`.
   - `meStaffId`: the signed-in staff's StaffId from the auth store (the shared-device operator if
     that is how the auth store exposes the actor — check `docs/features/staff/shared-device.md`).
   - `staffName(id)`: the preloaded staff store's name lookup.
   - `book(workDate)`: POST `/attendance/day-off`; on success add the returned row to `rows`. On
     failure throw the app's API error. For a 409: reload rows first, and if that date now has
     someone else's DAY_OFF, make the thrown message `"<Name> just took <Weekday>. Pick another day."`
     (e.g. "Bee just took Saturday. Pick another day."); otherwise pass the server message through.
   - Delete every mock constant/helper (`MOCK_ME`, `MOCK_NAMES`, `mockRow`, `mockRows`, latency,
     `conflictPending`).
3. Make `AttendanceRow` / `AttendanceStatus` in `src/features/attendance/attendance.types.ts` derive
   from the contract per the repo's type conventions (no `z.infer` exports from schema files; derive
   next to the consumer).

## Verify

`npm run typecheck:web`, `npm run typecheck:api`, `npx vite build`, `npm run check:cross-feature-imports`.
Keep existing line endings; do not rewrite whole files. Report: files changed, commands run with
results, anything not done.
