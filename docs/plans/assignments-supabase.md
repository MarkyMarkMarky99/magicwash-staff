# Assignments in Supabase, with photos

Status: plan, 2026-12-10, after Codex reviews on 2026-12-09 and an advisor review on 2026-12-10.
Not started.

## Goal

- Move the assignment register out of `logs/personal/assignments.json` into Supabase (cloud
  project `wymjbjvagliuovkckmwz`). MagicwashAI stays the only writer.
- An admin can attach photos when assigning work through their Secretary, to explain the job.
- An employee can attach proof photos when reporting the work done through their Secretary.

## Owner decisions

- Storage is Supabase, managed by MagicwashAI. Not Google Sheets. (2026-12-09)
- Photos on assign and on done. (2026-12-09)
- The web shows photos through short-lived Supabase signed URLs; the bucket stays private.
  (2026-12-10)
- Later, the web may read assignments straight from Supabase; writes stay in MagicwashAI.
  (2026-12-10)

## Decided here (small, change if the owner disagrees)

- Up to 3 photos per assign and up to 3 per done report. Proof photos are optional.
- The Secretary normalises each photo before sending it to main: auto-rotate, EXIF stripped,
  longest side 1600 px, JPEG q80, at most 1 MB after encoding. About 300 KB each, so the 1 GB
  free storage holds about 3,000 photos. Kept as long as the row.
- Who may see a photo: the assignee and any current admin, checked against the live Staff record,
  not a cached role. Only admins create Secretary assignments, so the creator is covered.
- Photos travel only on the Secretary path. Department-agent assignments stay text-only.
- Photos are bound to a draft made on the message that carried them (see "Photo drafts"), so the
  owner's confirmation can never pick up an unrelated photo.

## What does not change

- Who may do what. A Secretary `assign` needs an admin owner on a direct owner turn. Department
  agents create, list and close assignments for active staff in their department, with an order
  ID and the 3-open / 3-per-day quota. Employees see, note and complete only their own work;
  admins list and cancel any. These checks stay in MagicwashAI. Assignment routes are not in the
  Vercel permission table; MagicwashAI is the authorization boundary.
- Delivery, follow-ups, due and overdue notices and push notices behave as today. In Secretary
  mode there is no daily summary today, and that stays so.
- Production already runs `ASSIGNMENTS_TARGET=secretary` and `PERSONAL_ENABLED=0` (checked
  2026-12-10). The cut-over re-checks this, and that every open human-made row's `report_to` is a
  `secretary:` target. Department-made rows report to their creating agent id.

## Supabase setup

- Schema `ops`, not in the Data API's exposed schemas. The browser never talks to the database.
- MagicwashAI connects with `pg` (small pool) through the session pooler, `SUPABASE_DB_URL`.
- Private Storage bucket `assignment-photos`, written with `SUPABASE_URL` and
  `SUPABASE_SECRET_KEY`. Objects are uploaded with `cacheControl: 0`; the expiry test runs on the
  plan actually deployed (Smart CDN arrives with Pro).
- The three values live only in MagicwashAI's `.env`. The owner pastes them; no agent echoes them.
- Free plan pauses an idle project. Main runs a `select 1` once a day, but Supabase does not
  promise that prevents a pause. If the project ever pauses, move it to the Pro plan.

## Tables (`ops` schema)

- `assignments`, one row per assignment:
  - `id uuid pk`, `version int`
  - `idempotency_scope text not null` (`human` for every admin-made assignment, the agent id for
    department writes), `idempotency_key text not null`; unique together
  - `creator_agent_id text null` (department agent id; null for human-made)
  - `assignee_staff_id text`, `assignee_name text`
  - `created_by jsonb`, `requested_by_admin text null`, `report_to text`
  - `detail text`, `due_at timestamptz null`, `due_at_text text null` (the original string, kept
    for an exact export), `order_id text null`
  - `status text` (`open|done|cancelled`), `due_notified bool`, `reminded text[]`
  - `done_turn_id text null`
  - `brief_draft_id text null unique`, `proof_draft_id text null unique` (the photo draft each write
    consumed)
  - `log jsonb` (the ordered history array, as today)
  - `created_at timestamptz`, `updated_at timestamptz`
- `assignment_photos`: `id uuid pk`, `assignment_id fk`, `stage` (`brief|proof`), `position int`,
  `storage_path text unique`, `caption text`, `uploaded_by text`, `bytes int`, `created_at`.
- `assignment_deliveries`, the outbox: `id text pk`, `destination`, `mode`, `text`, `status`,
  `attempts`, `next_attempt_at`, `turn_id text null`, `seq bigserial` (order),
  `assignment_refs jsonb`, `extra jsonb` (action target and type, notice kind, `sentEvents`,
  reason, photo ids to reference).
- `assignment_state`, one row: `daily_done date`, `backup_done date`.

## MagicwashAI changes

### Store

- New `src/db/postgres.js` and `src/db/storage.js` (upload, sign, download, delete). Direct chat
  reuses both later.
- `ASSIGNMENTS_STORE=file|supabase` picks the store. `file` is today's JSON register, extended to
  keep photo rows, and is the rollback.
- No in-memory cache in Supabase mode. Each request reads and writes Postgres in a short
  transaction:
  - done, cancel, note and reminder: `select … for update` the row inside the transaction, then
    derive the new log, version and outbox from that locked copy, so no change overwrites another.
    Photos are uploaded before the transaction; only the row change happens under the lock. If the
    locked row is no longer open: done by this same `done_turn_id` (or `proof_draft_id`) returns the
    row as success, anything else returns an explicit conflict, never a row that looks like
    success;
  - create: the unique idempotency key makes a replay return the existing row; the department
    quota check runs inside the create transaction with a per-agent advisory lock;
  - every change writes the assignment row and its outbox rows in the same transaction.
- If a commit result is unknown (connection dropped), look the operation up before answering or
  retrying: create by its idempotency key, done by `done_turn_id`, cancel by status `cancelled`
  with the cancelling admin in the log, a note by its turn id stored in the log entry.
- Callers become async and await: `create`, `close`, `update`, `cancel`, `mine`, `list`,
  `agentAssignments`, `staff`, `prepareTurn`, `canPublish`, `finishTurn`, `process`, `deliver`,
  `deliverRemote`, `tick`, `backup`. The gateway wrapper for `/agents/personal/assignments`
  (`src/appointments/http.js`) awaits the registry. The one-minute interval gets an async error
  handler and an overlap guard.
- Chat-turn hooks (`prepareTurn`, `canPublish`, `finishTurn`) catch database errors themselves and
  never let them escape into `drain()` (`src/appointments/service.js`), which would stop the
  agent's worker. A database error is a third outcome, `retry`, distinct from today's `false`
  (which suppresses the turn): the service ends the turn as deferred, and the processor moves the
  delivery back to `pending` with a backoff and runs it as a fresh turn. A `finishTurn` failure
  after publication keeps today's journal reconciliation.
- Only the assignment branch of boot recovery moves after the registry is wired. Daily-schedule
  and reminder recovery stay in `TeamAgentService.recover()`.
- New delivery ids gain a purpose (`<assignmentId>:<version>:<destination>:<purpose>`, for example
  `assignee-followup` and `manager-followup`), so two notices for the same version and destination
  no longer collide. Imported ids are kept as they are.
- New rows set `noticeKind` explicitly, including `overdue` on the assignee's due notice, which today
  is inferred from the `due:` id prefix. Imported rows keep the prefix-based inference.

### Photo drafts

- New Secretary op `photo-draft { op, fields, imageIndexes, captions? }`, owner-only, current turn
  only. `op` is `assign` or `assignment-done`; `fields` is the exact write the owner will confirm
  (`{ assigneeStaffId, detail, dueAt }` or `{ id, note }`). It normalises the chosen images in the
  Secretary, keeps them in the owner's private folder, and returns a `draftId`. Drafts expire after
  30 minutes.
- One pending draft per owner, op and target (assignee for `assign`, assignment id for
  `assignment-done`). A new draft for the same target supersedes the old one, which can no longer
  be used, and the Secretary asks for a fresh confirmation.
- The Secretary makes the draft on the message that carried the photos, then asks its
  confirmation question with the draft's photo count and captions.
- `assign` and `assignment-done` take optional `photoDraftId` instead of image indexes. The listener
  resolves the draft and checks owner, expiry, and that the draft's `op` and every field match this
  write exactly, so two drafts for the same employee cannot swap photos. It re-checks the turn is still current, and forwards the
  normalised JPEGs to main as base64 (`photos: [{ data, caption }]`) with the `photoDraftId`.
- Before needing the draft file, the listener asks main for a committed write by draft id
  (`/internal/secretary/photo-draft-result`, metadata only). It sends the owner, op and the
  normalised write fields; main returns the committed result only if all of them match that write,
  and a conflict otherwise. So a retry after a timeout works even once the draft file has expired,
  and a reused draft id never reports another write as success.
- Main records the draft id (`brief_draft_id` or `proof_draft_id`) in the same transaction as the
  write. A replay with that draft id returns the committed result, even after the draft file has
  expired; a different write with the same draft id is refused. The file-store export keeps both
  columns.
- The write journal (`startWrite`) records the draft id and captions, never bytes.
- The CLI (`secretary/tools/secretary.mjs`) and the `assignments` skill gain `photo-draft` and the
  `photoDraftId` argument. Image turns run through exec, so the CLI path is required.
- Main's `/internal/secretary/assign` and `/internal/secretary/assignment-done` get a 5 MB JSON
  limit, chosen by the internal router after authentication and before parsing; the receiver
  schemas (`secretary-http.js` and `bodyFields` in `assignments.js`) accept `photos`. Everything
  else keeps 32 KiB.
- Main re-validates each JPEG (bytes, pixels, decodable) with a buffer version of `inspectImage`.

### Assign and done with photos

- Assign: check idempotency first (a replay uploads nothing), upload each photo to
  `<assignmentId>/brief-<photoId>.jpg` outside the transaction, then commit the assignment, photo
  rows and outbox together. On a definite failure delete that attempt's uploads; on an unknown
  result leave them (a stray file costs nothing that matters).
- Done: if the row is already done with the same `done_turn_id`, return it; if it is no longer
  open, refuse; department assignments with photos are refused before upload. Otherwise upload
  `proof-<photoId>.jpg` and commit status, log, photo rows and outbox together.
- Upload and commit stay inside the internal client's 10-second deadline; tests replay after a
  timeout.

### Photos in chat

- Chat events carry photo references, not copies: the system event gets
  `assignmentPhotos: [{ assignmentId, photoId, stage }]`. `/internal/deliver` accepts that small
  field; no bytes cross it.
- The new-assignment notice to the assignee references the brief photos. The done notice to the
  admin who assigned the work references the proof photos, only if that person is an admin at
  delivery time per the live Staff record; otherwise it goes text-only. If the role lookup fails,
  the delivery retries.
- Viewing follows the same rule as everywhere: assignee or current admin. After a demotion no new
  URL is issued; a URL already issued works until it expires (10 minutes at most). Role checks for
  issuing use the fresh Staff directory read, not the 60-second directory cache.
- New read ops for the Secretary, both checked against the owner's live Staff record:
  - `assignment-detail { id }`: one assignment of any status with its photo list;
  - `assignment-photo { id, photoId }`: the photo must belong to that assignment. In app-server mode
    it returns an `inputImage` like `shop-note-image`; in exec mode it stages the file into the turn
    folder and returns the path. `pilot-transport.js` recognises it.
- The done notice text includes the assignment id.

### Gateway routes for the webapp

- The assignment list and the cancel result include `photos: [{ id, stage, caption }]`, no URLs, so
  a Storage outage cannot make a committed cancel look failed.
- New `POST /agents/personal/assignments/photo-urls { photoIds }` (max 20) re-reads the viewer from
  the live Staff record, checks each photo (assignee or current admin), and returns
  `{ id, url, expiresAt }` signed for 10 minutes. `Cache-Control: private, no-store`.
- Chat photo references use the same route.

## Webapp changes (`webapp-vue`)

- `shared/ai-gateway/tasks/team-agent.ts`: `photos` on assignments, `assignmentPhotos` on chat
  events, and a `fetchAssignmentPhotoUrls` call.
- Personal Assignments page: staff may open it too, scoped to their own assignments, all statuses;
  cancel stays admin-only. Route guard in `src/features/agents/routes.ts` changes from admin-only
  to admin-or-employee.
- The Assignments entry on the Agent List page (`AgentListPage.vue`) shows for employees too, so
  staff can reach their history even with no open assignment.
- Profile cards and the Personal Assignments page show thumbnails, "brief" and "proof", tap for
  full size. URLs are fetched when the thumbnails render and fetched again after `expiresAt`.
- `TeamAgentEventList.vue`: the `system` event branch shows `assignmentPhotos` thumbnails.
- UI goes to Sonnet. No new Vercel function, no permission-table rows.

## Backup and rollback

- Nightly full export: assignments (with `due_at_text` and the log array), photo rows, deliveries
  (all fields, including `sentEvents` and `turn_id`) and the state row, from one database snapshot
  (a repeatable-read transaction), in today's JSON file shape. The job first copies every photo
  object the snapshot references to `/app/backups/assignment-photos/`, by object key: each through
  a temp file, checked against the recorded `bytes`, then renamed. An existing file is skipped only
  if its size matches; then writes the JSON to
  `ASSIGNMENTS_BACKUP_DIR` (`/app/backups`, on the host) through a temp file and rename; only then
  sets `backup_done`. A failed copy leaves `backup_done` unset, so the next run retries. 14 days of
  JSON kept. Supabase database backups do not include Storage.
- Rollback after live writes: stop main, export into a fresh `assignments.json`, start with
  `ASSIGNMENTS_STORE=file`. Photos stay in Storage, so signing still works.
- Rehearse once on a copy: the file-store rollback, and restoring both photo stages from the disk
  backup into a test bucket.

## Migration

1. The owner pastes the three values into MagicwashAI's `.env`.
2. Apply the SQL migration: schema, tables, indexes, private bucket.
3. Stop main. Copy `assignments.json` from the deployed `/app/logs` volume. Check the deployed flags
   are still Secretary mode, every open human-made row reports to a `secretary:` target, and every
   department-made row reports to its creating agent.
4. The import checks for duplicate delivery ids first. Each duplicate is resolved against the chat
   event ids and the turn journals' `source.deliveryId`: an id already published keeps it, a
   distinct unsent notice gets a new id. An unresolved duplicate stops the import.
5. Import in one transaction, keeping every field: versions, the log array, reminder flags,
   delivery ids, destinations, action fields, status, attempts, retry time, refs, `turn_id`,
   `sentEvents`, and the daily and backup markers.
6. Export from Supabase and compare with the source: timestamps by instant, `due_at_text`
   exactly, dates as Bangkok dates, missing optional fields by their defaults, delivery ids,
   `turn_id` and `sentEvents` exactly.
7. Rehearse on a copy first, with one human-made and one department-made assignment: restart with
   one `running` delivery and one partly sent remote delivery, and check both finish once.
8. Start main with `ASSIGNMENTS_STORE=supabase`.

## Tests

- Store: a done and a cancel racing on one assignment; replayed create for human and department
  keys; the department quota under two concurrent creates; an unknown commit resolved by lookup;
  the import on a copy of the live file, including a duplicate delivery id.
- Hooks: a database error in `prepareTurn`, `canPublish` or `finishTurn` does not stop the worker;
  an ordinary chat message still runs while the assignment delivery is deferred; the delivery
  finishes on retry.
- Done or cancel while a note lands on the same assignment: done succeeds and both log entries
  survive; a cancel after done gets a conflict, not a row.
- Overdue: an open job triggers the assignee push; a job closed before dispatch suppresses it.
- Backup: a JPEG copy interrupted halfway is redone on the next run.
- Photo drafts: another owner's draft, an expired draft, a draft made for a different assignee or
  assignment, a draft whose detail or due time differs from the write, and a draft reused on a
  second write are rejected; two drafts for different jobs to the same person cannot swap; a retake
  for the same assignment and note supersedes the older draft; a replay after a timeout returns the
  committed result even after the draft file is deleted, and a reused draft id with different
  fields gets a conflict; bytes never reach the write journal.
- Photos: bad bytes, over 3, oversized body rejected; EXIF stripped; failed commit deletes uploads;
  replay uploads nothing; department done with photos refused.
- Access: a staff member gets no URL for another person's photo; an admin does; a demoted admin
  with a warm auth cache gets no new URL through the web route or the Secretary ops; a signed URL
  fetched just before expiry stops working after it; a staff member with no open assignment
  reaches their history from the Agent List and sees proof photos of a done one.
- Live test with test data only; a real assignment only with the owner's OK.

## Later

- Link an assignment to a job ticket (`job_ticket_id`), so done can close the ticket or award
  points.
- Move direct chat to the same Supabase project.
- Direct web reads from Supabase: Firebase as Supabase third-party auth, a Firebase-uid-to-StaffId
  and role mapping, and a `security_invoker` read-only view in an exposed schema with RLS on the
  tables (own work for staff, all for admins). Staff-key sessions stay on the gateway until they
  have a supported identity. Writes stay in MagicwashAI.
