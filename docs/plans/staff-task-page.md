# Staff task page (assignments on the WashQueue UI)

Status: plan, 2026-12-10. Replaces the list-only Assignments page with a WashQueue-style page where
admins create tasks and staff mark their own tasks done, with optional photos.

## Owner decisions (2026-12-10)

- Statuses stay `open → done`, plus the existing admin `cancelled`. No "started" status, no running timer.
- Only admins create tasks on the web. Cancel stays admin-only.
- A proof photo on done is optional. The assignee can finish with no photo and no note.
- Data stays in MagicwashAI (Supabase `ops.assignments`, private `assignment-photos` bucket). The Secretary
  chat stays a second way to assign and finish work; both paths write through the same registry and outbox.

## Current state

- Web reads: `GET /agents/personal/assignments` (admin all or `staffId`; employee scoped to self),
  `POST /agents/personal/assignments/photo-urls`, admin `POST /agents/personal/assignments/:id/cancel`
  (`C:\MagicwashAI\src\appointments\http.js:53`).
- Create and done exist only behind the Secretary capability (`Assignments.create`, `Assignments.update(…, true)`
  in `src/team-agents/assignments.js`), with photos only via Secretary photo drafts (`validatePhotoWrite`).
- Webapp page `/agents/personal-assignments` (`PersonalAssignmentsPage.vue`) is a card list with an admin Cancel.

## MagicwashAI changes

### Routes (public `/agents` router, before the `/:agentId` catch-all)

- `POST /agents/personal/assignments` — admin only. Body `{ requestId, assigneeStaffId, detail, dueAt, photos? }`.
- `POST /agents/personal/assignments/:id/done` — the assignee only (admins finish only their own tasks).
  Body `{ requestId, note?, photos? }`.
- Order inside each route: `authenticate` → reject anything but `actor.kind === 'staff'` (service-secret actors
  are refused) → live check through `liveStaff(actor.staffId)` (active row; for create, live role `admin`; the
  cached actor role is not trusted) → only then `express.json({ limit: '5mb' })` → handler. A body over the limit
  returns `PAYLOAD_TOO_LARGE` (413), malformed JSON `INVALID_INPUT`. Both set `Cache-Control: private, no-store`
  and use the cancel route's envelope. Cancel gains the same live admin check; its behaviour is otherwise unchanged.
- The registry receives a live actor `{ kind: 'staff', staffId, role, name }` built from the authenticated staff id
  and the live directory row (role and name from the row), for create, done and cancel alike.
- Error contract: `PAYLOAD_TOO_LARGE` (413) is added to `src/contracts/error-codes.js` and
  `response.schema.json`; the webapp gateway error schema (`contracts/ai-gateway/ai-gateway-api.schema.ts`) accepts
  `CONFLICT` and `PAYLOAD_TOO_LARGE`, so the client surfaces their status and server message. A client test decodes
  both through the real `ai-gateway.client.ts`.
- The routes exist only when `ASSIGNMENTS_STORE=supabase` and storage is configured; otherwise they return
  `NOT_FOUND` "assignment writes unavailable". Secretary and Personal paths are untouched by this gate.
- `requestId` is a client UUID v4, required.
- Photo wire format: `photos` is 1–3 `{ data, caption? }` (existing `photoPayload`); `data` is canonical padded
  base64 of the final JPEG bytes with no `data:` prefix; the JPEG is ≤ 1 MiB before encoding and ≤ 1600 px per
  side, re-validated by `decodePhotos`. An empty array is rejected; omit the key for no photos. The browser is
  the only normalisation step on this path (see Photo preparation).
- Each write gets a 30 s server deadline (`AbortSignal` passed to storage and the Postgres transaction, and a
  response deadline that returns `TIMEOUT`, as `secretary-http` does).

### Registry methods

- `webCreate(actor, body)` and `webDone(actor, id, body)` in `Assignments`. They do not fake a Secretary
  capability. The shared transaction body of `create` and `update(done)` moves into private helpers that take
  explicit `{ creator, adminId, reportTo, actionTarget, idempotencyKey, photos }`. Secretary draft handling
  (draft ownership, `matchPhotoDraft`, draft replay captions, the draft advisory lock) stays in the Secretary
  wrappers. Existing Secretary tests must pass unchanged.
- Create:
  - The creating admin must have an active Secretary when `ASSIGNMENTS_TARGET=secretary`; otherwise `FORBIDDEN`
    "Your Secretary is not active" (the report and action go to it, as on the Secretary path).
  - `createdBy = { kind: 'admin', staffId, name }`, `requestedByAdmin = staffId`, `reportTo = humanTarget(adminId)`,
    action target `humanTarget(adminId)`; idempotency scope `human`, key `web:<adminStaffId>:<requestId>`.
  - Each web write computes a request digest: SHA-256 over the normalised fields (create: `assigneeStaffId`,
    trimmed `detail`, `dueAt`; done: trimmed `note`) plus each photo's caption and base64 data in order. It is
    stored on the log entry the write adds (`log[0].digest` for create, the done entry's `digest`); no migration.
  - Replay runs first, before due-date and assignee validation: an existing row with that key is returned when its
    stored digest equals the request's; otherwise `CONFLICT`. The same digest check applies when the row is found
    under the advisory lock inside the transaction (a concurrent identical retry gets the winner's row; a
    different payload gets `CONFLICT`).
  - Then the Secretary create rules: live active assignee, assignee has an active Secretary, `dueAt` null or ISO
    with offset, future, within 60 days. `orderId` is not accepted on the web for now.
  - Advisory lock on the key (new row, as the Secretary create does).
- Done:
  - Check order, used both before decoding photos and again under the row lock: exists (`NOT_FOUND`) → belongs
    to the caller (`FORBIDDEN`) → replay (row done with `doneTurnId = 'web:<requestId>'` and the same digest →
    return it; same key with a different digest → `CONFLICT`) → open (`CONFLICT` "assignment is no longer open").
    Department items (`createdBy.agentId`) reject photos.
  - The write uses `assignmentScope(id)` with no advisory key, so the row is loaded `FOR UPDATE` like Secretary
    done and cancel; the transition, photo rows and outbox commit together.
  - Log entry `{ by: { staffId, name, role }, change: 'done' | 'done: <note>', digest }`,
    `doneTurnId = 'web:<requestId>'`.
- Upload ownership after `UnknownCommit`: the web recovery reads the row by key / `doneTurnId` and the
  assignment's photo rows, and sets `usedUploads` only when this attempt's photo ids are persisted. When recovery
  cannot decide, the objects are left in place (no cleanup). The existing Secretary no-draft branches are
  unchanged (they carry no photos).
- Outbox: the same messages, `actionType`s and `photoRefs` as the Secretary path (`assign` to the assignee;
  `assignment-done` event to `reportTo` with an action to the assignee's Secretary). Nothing new in delivery,
  push or chat rendering.
- Response for create, done, replay and cancel: `{ assignment }` in the list's row shape — the full row
  including `log`, and `photos` metadata for every stage read from `assignment_photos` in the same scope.
  `failedDeliveries` is not returned; the client keeps the previous value (0 for a new row).

### Tests (MagicwashAI)

- Unit and Postgres: admin create with and without photos; replay with the same and with different fields;
  replay with the same fields but different photo bytes (409); replay after the due time has passed; two admins with the same `requestId`; non-admin, demoted admin (live role)
  and service actor refused; inactive assignee; assignee or creator without Secretary; bad `dueAt`.
- Done by the assignee with and without photos and note; replay (also after the row is done); different note or
  proof on the same key (409); another staff
  403; department item with photos rejected; done after cancel 409.
- Concurrency: web done vs cancel and web done vs Secretary done at the same time — exactly one wins, one outbox.
- Fault injection: `UnknownCommit` on create and on done with photos — committed attempt keeps its objects;
  a concurrent losing retry removes only its own objects.
- Routes: auth and live check happen before body parsing; 413 over 5 MB; routes absent in file mode; outbox
  rows equal the Secretary path's for the same input, including separate creator and assignee recipients.

## Webapp changes

### Gateway contract (`shared/ai-gateway/tasks/team-agent.ts`)

- `createPersonalAssignment(access, input)` and `completePersonalAssignment(access, id, input)`, each with a
  45 s client timeout; result `{ assignment }` (the cancel result schema, renamed to a neutral name).
- The assignment schema gains a lenient `log` (array of `{ at, by, change }`, default `[]`).
- `src/data/team-agent/personal-assignments.store.ts` gains `create` and `complete`; a returned row replaces
  or inserts by id and keeps the old `failedDeliveries`, but only when the row matches the current staff filter
  (a task created for someone else is not inserted into another person's view). Loads carry a sequence number and
  their filter; a response older than the latest request, for another filter, or older than the last write is
  dropped. A failed background refresh of the same filter keeps the current rows and shows a notice; a failed load
  after the filter changed clears the list and shows the error.

### Photo preparation

- `src/utils/prepare-assignment-photo.ts`: like `prepareChatImage` (browser decode applies EXIF orientation;
  canvas re-encode strips metadata) at max side 1600, JPEG 0.8, stepping quality down to 0.5 until ≤ 1 MiB, then
  canonical base64 without a prefix. A photo that cannot get under 1 MiB is refused in the sheet with a message.
  Works for camera captures and gallery files.

### Page

- Same route `/agents/personal-assignments`, same guard (admin or employee), same Agent list entry. Title "Tasks".
- Entry from the staff profile (`/staff/:staffId`, owner request 2026-12-10): a "Tasks" button in the header of
  the profile's assignments card opens `/agents/personal-assignments?staff=<staffId>`. It shows wherever the card's
  `assignmentAccess` allows (admins on any profile, staff on their own) and stays visible when there are no open
  tasks (the card then shows only its header and the button, instead of hiding). Staff land on their own tasks
  (the server scopes them; the `?staff` key is ignored for employees). Profile cards that admins tap open the same
  filtered page.
  Built in `src/features/agents/`, following WashQueue's look; WashQueue files are neither copied nor changed.
- `ListPageLayout` + `GenericTabs`: Open (default, no query key), Done, All, each with a count; `?tab=` with
  `router.replace`. The list loads `status=all` and filters on the client.
- Admin staff filter: a floating pill at the bottom (position and safe-area handling of `WashQueueModeSwitch`)
  showing "Everyone" or a staff name; it opens a dropdown of active staff from the staff directory. Lives in
  `?staff=<StaffId>` and is passed to the list call. Employees see no pill; the server scopes them.
- Sections (`SectionHeader` look of WashQueue: lime left bar, title, small subtitle): Open (sorted by `dueAt`
  ascending, nulls last), then a collapsible Done, then (All only) a collapsible Cancelled. Done and Cancelled
  sort by their last log time, newest first. An empty Open section keeps its header, a one-line empty message
  and, for admins, the New button.
- Row (`TaskRow` on `BaseSwipeCard`): left column the due time large (`HH:mm`) over the day small
  ("Today", "Tomorrow", `d MMM`, or a muted "–" for no due); then the assignee with a "You" badge, an uppercase
  status line (DUE / OVERDUE / DONE / CANCELLED, coloured), the detail clamped to two lines, `Order <orderId>`
  when present, the creator, a failed-deliveries badge when `failedDeliveries > 0`; a 56 px tile with the first
  brief photo (count badge when more) that opens the existing photo viewer. Open overdue rows wear the
  WeightPrompt frame in the warning colour (no timer tab).
- Swipes: right on an open row whose assignee is the viewer reveals a lime Done panel; a tap opens the Done
  sheet. Left on an open row, admins only, reveals the red Cancel panel and its confirmation. Other directions
  snap back. Hidden focusable buttons for each action, one open row at a time, outside press closes it — as in
  WashQueue.
- Done sheet (`?done=<id>`): the task detail line, an optional note (≤ 1000), Add photo (camera via
  `CameraOverlay` as `?shoot=proof`, or a gallery file; up to 3, removable thumbnails), Discard / Done. Done is
  enabled at once.
- New task sheet (admin; `StickerFab` "New" in the header of the topmost section; `?new=1`): assignee picker
  (active staff), detail (required, ≤ 1000), optional due date + time (Bangkok, sent as ISO `+07:00`; future,
  within 60 days), up to 3 brief photos (camera `?shoot=brief` or gallery), Discard / Assign. Assign is enabled
  once assignee and detail are set.
- Submitting (both sheets): buttons disabled while photos are prepared and while saving. The `requestId` is made
  with `crypto.randomUUID()` when the sheet opens.
  - Success: the returned row is applied, the sheet closes and the draft resets.
  - Definite rejection (any 4xx except 408 and 409, e.g. `INVALID_INPUT`, `FORBIDDEN`, 413): tinted notice in the
    sheet, the draft stays editable, and the next submit uses a new `requestId`.
  - Ambiguous failure (network error, timeout, HTTP 408, 5xx, or `INVALID_RESPONSE` — a 2xx the client could not
    parse): the draft locks read-only and the notice offers Retry (resends the identical payload and `requestId`)
    or Discard; it never edits and resends under the same key. The list also reloads in the background.
  - 409 on Done (closed elsewhere, or same key with a different payload): the list reloads, the sheet closes, and
    the message shows on the row, or at the top of the list when the row left the current tab.
  - 409 on New (same key with a different payload — only possible through a bug): the notice shows in the sheet,
    the draft unlocks, and the next submit uses a new `requestId`; the list reloads.
  - Cancel: on 409 or an ambiguous failure the list reloads and the confirm closes; the message shows on the row
    or at the top of the list. A reload that shows the row cancelled counts as success.
- Detail sheet (`?task=<id>`, tap on a closed row): assignee, status, full detail, due, order, creator and
  created time, the log (created, done with note, cancelled) in Bangkok time, and the photos through the shared
  `AssignmentPhotos` (Brief and Proof groups, existing `?assignmentPhoto=` viewer). A missing id renders nothing.
- Row actions show the row's busy veil until the server answers, then the returned row is applied (no
  optimistic move). A failure shows the error on the card for 6 s.
- Refresh every 30 s while mounted (skipped while a write is in flight) and on visibility; overdue state is
  recomputed on each tick. Excluded from KeepAlive.

### Docs

- New `docs/features/agents/tasks-page.md` (indexed in `CLAUDE.md`), replacing the Assignments page section of
  `agent-chat.md` with a link. MagicwashAI docs gain the two routes and the web-writer gate.

### Verification

- `npm run typecheck:web`, `typecheck:api`, `vite build`, team-agent dry tests with the real envelope for both
  new calls.
- Real-browser test on the live stack (owner self-assigns; test tasks go to the owner only), three tasks:
  1. Brief photo; check the assign line and thumbnail in the Secretary chat first, then Done with a proof photo
     taken on a phone held sideways (orientation correct) plus a gallery photo.
  2. No photos; Done with no photo and no note.
  3. Cancel.
  Also one maximum-size request (3 photos near 1 MiB) through the gateway URL, and WashQueue unchanged.
  Separate creator and assignee recipients are covered by the outbox tests.

## Order of work

1. MagicwashAI routes + methods + tests (Sol), review every line, deploy containers, smoke the routes.
2. Webapp contract + store + photo preparation (Sol) and page UI (Sonnet), in parallel; integration by Sol.
3. Review, gates, real-browser test, then push on the owner's OK.

## Later

- A "started" status and in-progress timer.
- Paging or a date window for Done once the list grows.
- `orderId` on web-created tasks.
- Extract shared section/carousel components from WashQueue once both pages need identical behaviour.
