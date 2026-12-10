# Tasks page

`/agents/personal-assignments` (`personal-assignments`, admin or employee; anyone else is redirected to `/agents`) is the Tasks page: admins create tasks for staff and staff mark their own tasks done, with optional photos. It is the same route and guard as the former Assignments page, the entry in the Chats list is "Tasks", and it is built in `src/features/agents/` on the WashQueue look (`ListPageLayout`, `GenericTabs`, swipe rows, stickers, bottom sheets). WashQueue files are not shared or changed. The page is excluded from `KeepAlive` (`PersonalAssignmentsPage` in `App.vue`). The plan is `docs/plans/staff-task-page.md`; the MagicwashAI side (create and done routes, registry, outbox) is documented there. Tasks created in the Secretary chat appear here too.

## Data

- All reads and writes go through the AI gateway (`@shared/ai-gateway/tasks/team-agent`, `src/data/team-agent/team-agent.service.ts`) and `usePersonalAssignmentsStore`. Statuses are `open`, `done` and `cancelled`. Response fields are parsed leniently.
- The list loads `status=all` once and the tabs filter in memory, so their counts stay correct. `GET /agents/personal/assignments` also takes `staffId` (admins may pass any id; a staff caller gets only their own and the page never sends one for staff). The staff profile reads `status=open&staffId=<id>` through `useStaffOpenAssignmentsStore` (see [Staff profile](../staff/profile.md)).
- The store loads with the staff filter (`load('all', staffId)`), creates (`create`), completes (`complete`) and cancels (`cancel`); a returned row replaces or inserts by id when it matches the active filter and keeps the previous failed-delivery count. Changing filters clears the rows before loading. A failed refresh for a loaded filter keeps the list and shows a notice. Older list responses are ignored after a newer load or a successful write.
- Each task carries `photos: [{ id, stage: 'brief' | 'proof', caption }]` and `log: [{ at, by, change }]`. Signed photo URLs come from `POST /agents/personal/assignments/photo-urls` through `resolveAssignmentPhotoUrls` (`src/data/team-agent/assignment-photo-urls.ts`): ids requested in the same tick share one call and a cached URL is reused until 30 s before it expires.
- Draft photos are prepared in the browser by `prepareAssignmentPhoto` (`src/utils/prepare-assignment-photo.ts`) and sent as padded base64 JPEG without a data URL prefix, up to 3 per request. The browser applies image orientation and re-encodes at a maximum of 1600 pixels per side, starting at JPEG quality 0.8 and stepping down to 0.5 to fit within 1 MiB per image.

## Layout

- `GenericTabs`: Open (default, no query key), Done and All, each with a count; the tab lives in `?tab=` (`done` or `all`) and changes with `router.replace`, keeping other query keys.
- Sections use the shared `SectionHeader` (lime bar, title, small subtitle) through `TaskSection`. Open (soonest due first, no due last) is shown on Open and All; Done on Done and, when not empty, on All; Cancelled only on All when not empty. Done and Cancelled sort by their last log time, newest first. In All, Done and Cancelled are collapsible. An empty Open or Done section keeps its header and a one-line empty message.
- The admin "New" `StickerFab` sits in the header of the topmost section.
- Admins see a floating pill at the bottom (`TaskStaffFilter`, same position and safe-area inset as the WashQueue mode switch) showing "Everyone" or a staff name. It opens a dropdown (`BaseDropdown`) of active staff from the staff directory. The choice lives in `?staff=<StaffId>` and is passed to the list call. Employees see no pill and the page ignores `?staff` for them.
- The page notice shows a failed refresh for an already loaded list. An initial or changed-filter load that is pending or fails shows the `ListContainer` placeholder titled "Tasks" with "Try again". Pull-to-refresh reloads the list.

## Row

`TaskRow` on `BaseSwipeCard`:

- Left column: the due time large (`HH:mm`) over the day small (Today, Tomorrow or `d MMM`); a muted "–" when there is no due time.
- Middle: the assignee with a "You" badge and a failed-deliveries badge when `failedDeliveries > 0`, an uppercase coloured status line (Due, Overdue, Done, Cancelled; Open for an open task with no due time), the detail clamped to two lines, then `Order <orderId>` and the creator when present.
- Right: a 56 px tile with the first brief photo (a count badge when the task has more photos). It opens the shared `PhotoViewer` route-owned as `?assignmentPhoto=<photoId>` (`useQueryPhotoRoute`), on all of the task's photos.
- An open task past its due time wears the WashQueue frame (border and offset shadow) in the warning colour, with no timer tab. The overdue state is recomputed on every refresh tick.
- Swipe right on an open row whose assignee is the viewer reveals a lime Done panel; its button opens the Done sheet. Swipe left on an open row, admins only, reveals the red Cancel panel; its button opens a confirmation. Other directions snap back. Each action also has a hidden focusable button, one open row at a time, and a press outside closes the open row.
- A tap on a row opens the detail sheet.
- Cancel shows the row's busy veil until the server answers, then the returned row is applied (no optimistic move). A failure shows the error on the card for 6 s, or in the page notice when the row is no longer listed. On any cancel failure the list reloads and the confirmation closes; a reload that shows the row cancelled counts as success and shows no message.

## Sheets

Sheets are route-owned query overlays (`useTaskOverlay`, same rules as [Navigation](../../conventions/navigation.md)) built on `TaskSheet`, a `DetailOverlay` with a sticky footer. A camera capture is the `?shoot=brief` or `?shoot=proof` overlay on top of the sheet (`CameraOverlay`); the sheet hides while the camera is open and its draft survives. Closing the sheet discards the draft.

- Done sheet (`?done=<id>`): the task detail, an optional note (up to 1000 characters), up to 3 proof photos (camera or gallery, removable thumbnails), Discard and Done. Done is enabled at once. It opens only for the assignee's own task; for another person's task the overlay is closed.
- New task sheet (`?new=1`, admins): assignee picker (`FormPicker`, active staff), task text (required, up to 1000), optional due date and time (Bangkok, sent as ISO `+07:00`; in the future and within 60 days; both or neither), up to 3 brief photos, Discard and Assign. Assign is enabled once the assignee and the text are set; a due-time problem shows under the date fields.
- Detail sheet (`?task=<id>`): assignee, status, full detail, due, order, creator and created time, the history (created, done with note, cancelled) in Bangkok time, and the photos through the shared `AssignmentPhotos` (Brief and Proof groups, `?assignmentPhoto=` viewer). A missing id renders nothing.

### Submitting

Both sheets use `useTaskSubmit`. The `requestId` is a `crypto.randomUUID()` made when the sheet opens. Buttons are disabled while photos are prepared and while saving, and the sheet cannot be closed while saving. A photo that cannot be prepared (too large after resizing, unreadable) is refused in the sheet with a message. Outcomes are classified from the gateway error's `status` and `code` (`classifyTaskSubmitError`):

- Success: the store applies the returned row, the sheet closes and the draft is gone.
- Definite rejection (a 4xx except 408 and 409, for example `INVALID_INPUT`, `FORBIDDEN`, 413): a tinted notice in the sheet, the draft stays editable and the next submit uses a new `requestId`.
- Ambiguous failure (network error, timeout, 408, 5xx or `INVALID_RESPONSE`): the draft locks read-only and the warning notice offers Retry (the identical payload and `requestId`) or Discard; the payload is never edited and resent under the same key. The list also reloads in the background.
- 409 on Done (closed elsewhere, or the same key with a different payload): the sheet closes, the list reloads, and the message shows on the row, or at the top of the list when the row left the current tab. If a background reload shows the task done while the Done sheet is locked, that counts as success.
- 409 on New (the same key with a different payload, only possible through a bug): the notice shows in the sheet, the draft unlocks, the next submit uses a new `requestId` and the list reloads.

## Refresh

The list reloads every 30 s while the page is mounted (skipped while a write is in flight) and when the tab becomes visible again; the overdue state and the Today/Tomorrow labels are recomputed on each tick.

## Files

- `src/features/agents/pages/PersonalAssignmentsPage.vue` owns loading, tabs, the staff filter, row actions and the overlays.
- `src/features/agents/components/`: `TaskRow`, `TaskSection`, `TaskStaffFilter`, `TaskSheet`, `TaskPhotoField`, `TaskNewSheet`, `TaskDoneSheet`, `TaskDetailSheet`.
- `src/features/agents/composables/`: `useTaskOverlay`, `useTaskSubmit`, `useTaskDraftPhotos`, `useTaskPhotos`.
- `src/features/agents/utils/`: `task-display.ts`, `task-due.ts`, `task-submit.ts`.
