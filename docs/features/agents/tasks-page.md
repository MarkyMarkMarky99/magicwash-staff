# Tasks page

`/agents/personal-assignments` (`personal-assignments`, admin or employee; anyone else is redirected to `/agents`) is the Tasks page: admins create tasks for staff and staff mark their own tasks done, with optional photos. It is the same route and guard as the former Assignments page, the entry in the Chats list is "Tasks", and it is built in `src/features/agents/` on the WashQueue look (`ListPageLayout`, `GenericTabs`, swipe rows, stickers, bottom sheets). WashQueue files are not shared or changed. The page is excluded from `KeepAlive` (`PersonalAssignmentsPage` in `App.vue`). The plan is `docs/plans/staff-task-page.md`; the MagicwashAI side (create and done routes, registry, outbox) is documented there. Tasks created in the Secretary chat appear here too.

## Data

- All reads and writes go through the AI gateway (`@shared/ai-gateway/tasks/team-agent`, `src/data/team-agent/team-agent.service.ts`) and `usePersonalAssignmentsStore`. Statuses are `open`, `done` and `cancelled`. Response fields are parsed leniently.
- The list loads `status=all` once and splits it into sections in memory. `GET /agents/personal/assignments` also takes `staffId` (admins may pass any id; a staff caller gets only their own and the page never sends one for staff). The staff profile reads `status=open&staffId=<id>` through `useStaffOpenAssignmentsStore` (see [Staff profile](../staff/profile.md)).
- The store loads with the staff filter (`load('all', staffId)`), creates (`create`), completes (`complete`) and cancels (`cancel`); a returned row replaces or inserts by id when it matches the active filter and keeps the previous failed-delivery count. Changing filters clears the rows before loading. A failed refresh for a loaded filter keeps the list and shows a notice. Older list responses are ignored after a newer load or a successful write.
- Each task carries `photos: [{ id, stage: 'brief' | 'proof', caption }]` and `log: [{ at, by, change }]`. Signed photo URLs come from `POST /agents/personal/assignments/photo-urls` through `resolveAssignmentPhotoUrls` (`src/data/team-agent/assignment-photo-urls.ts`): ids requested in the same tick share one call and a cached URL is reused until 30 s before it expires.
- Draft photos are prepared in the browser by `prepareAssignmentPhoto` (`src/utils/prepare-assignment-photo.ts`) and sent as padded base64 JPEG without a data URL prefix, up to 3 per request. The browser applies image orientation and re-encodes at a maximum of 1600 pixels per side, starting at JPEG quality 0.8 and stepping down to 0.5 to fit within 1 MiB per image.

## Layout

- Sections use `TaskSection`, a copy of the WashQueue section header (lime left bar, title, small uppercase subtitle, the action sticker beside the title block rather than centred on it). There are no tabs: one list shows Tasks, the open tasks (soonest due first, so overdue tasks lead and no due comes last), then Done and Cancelled when not empty. Done and Cancelled sort by their last log time, newest first, and are collapsible. An empty Open section keeps its header and a one-line empty message.
- The admin "New" `StickerFab` sits in the header of the topmost section.
- The first section is titled "Tasks". For admins its subtitle is the staff filter (`TaskStaffFilter`, through `TaskSection`'s `subtitle` slot): "Everyone" or the chosen staff name with a chevron (`expand_more`), opening a dropdown (`BaseDropdown`) of active staff from the staff directory. The choice lives in `?staff=<StaffId>` and is passed to the list call. Employees see their own name as a plain subtitle, and the page ignores `?staff` for them. There is no floating control at the bottom.
- The page notice shows a failed refresh for an already loaded list. An initial or changed-filter load that is pending or fails shows the `ListContainer` placeholder titled "Tasks" with "Try again". Pull-to-refresh reloads the list.

## Row

`TaskRow` on `BaseSwipeCard`, styled after the in-machine WashQueue row (the visuals are copied into the agents feature, not imported):

- Only overdue tasks are framed: a 2 px warning-colour border with a wobbly radius and a `4px 4px 0` offset shade, a 70% mix of the edge colour with black. Every other row, open, done or cancelled, is an unframed soft white card. Overdue tasks are listed first because Open sorts by due time. `TaskSection` takes a `framed` prop with WashQueue's framed list spacing, and the page passes it for the Open section only while that section holds an overdue task.
- An overdue task wears a tilted warning pill above the card with white text: "Overdue 15m", "Overdue 2h 10m" or "Overdue 3d". Other rows have no pill; their due time is the `Due` line under the name.
- Right: a 56 px thumb. With photos it is the first brief photo, with a count badge in the bottom-right corner when the task has more; it opens the shared `PhotoViewer` route-owned as `?assignmentPhoto=<photoId>` (`useQueryPhotoRoute`), on all of the task's photos. Without photos it is a muted tile with the assignment icon, and a tap opens the row. The thumb carries no status bubble.
- Left: a first line with the assignee, an uppercase status badge on done and cancelled rows only (Done in the success tone, Cancelled in the neutral tone; open rows show their state through the due line, and overdue rows also through the frame and pill), a "You" badge and a failed-deliveries badge when `failedDeliveries > 0`. Under it, when there is a due time, `Due <day> <month> <HH:mm>` in small bold text, in the warning colour when overdue. Then the detail clamped to two lines. The order and the creator appear only in the detail sheet.
- Swipe right on an open row whose assignee is the viewer reveals a lime Done panel; its button opens the Done sheet. Swipe left on an open row, admins only, reveals the red Cancel panel; its button opens a confirmation. Other directions snap back. Each action also has a hidden focusable button, one open row at a time, and a press outside closes the open row.
- A tap on a row opens the detail sheet.
- Cancel shows the row's busy veil until the server answers, then the returned row is applied (no optimistic move). A failure shows the error on the card for 6 s, or in the page notice when the row is no longer listed. On any cancel failure the list reloads and the confirmation closes; a reload that shows the row cancelled counts as success and shows no message.

## Sheets

Sheets are route-owned query overlays (`useTaskOverlay`, same rules as [Navigation](../../conventions/navigation.md)) built on `TaskSheet`, which looks like the WashQueue Book dialog: a near-full-height bottom sheet (`ConfirmOverlay` with panel styles keyed to a content class), a 22 px extrabold title, a grey description paragraph under it, a close X at the top right and a sticky footer with Discard and the primary button. Backdrop, Escape and the X do nothing while a save is in flight. A camera capture is the `?shoot=brief` or `?shoot=proof` overlay on top of the sheet (`CameraOverlay`); the sheet hides while the camera is open and its draft survives. Closing the sheet discards the draft.

Fields use `TaskTabField`, the WeightField look: a dark tab label tilted over the top-left corner, a thick primary edge with the offset shadow, and error colours when invalid. The control sits borderless inside it at the WeightField input font size: a native textarea, date or time input, or the `FormPicker` trigger with its own label hidden visually.

The photo area (`TaskPhotoField`) is first in both sheets. With no photo it is the dashed "No photo yet" box (`PhotoCapturePanel`), tappable, with the hint "Optional. Tap to add one." With photos it is a three-column grid of square thumbs with a remove button, a "Preparing" spinner tile while a photo is processed, and a dashed "Add" tile while under 3. Tapping the box or the "Add" tile opens a small menu centred on the area: "Take photo" opens the in-app camera and "Photo library" opens the device file picker (several images at once, still up to 3 in total). Escape or a press outside closes only the menu. There is no separate photo button or counter.

- Done sheet (`?done=<id>`): description "Add a note or a photo of the finished work if you have one. Both are optional.", up to 3 proof photos, the task detail, an optional note (up to 1000 characters), Discard and Done. Done is enabled at once. It opens only for the assignee's own task; for another person's task the overlay is closed.
- New task sheet (`?new=1`, admins): description "Choose who does it and write what to do. A photo is optional.", up to 3 brief photos, the assignee picker (`FormPicker`, active staff), task text (required, up to 1000), optional due date and time side by side with a "Clear due time" button (Bangkok, sent as ISO `+07:00`; in the future and within 60 days; both or neither), Discard and Assign. Assign is enabled once the assignee and the text are set; a due-time problem shows under the date fields and turns them red.
- Detail sheet (`?task=<id>`): assignee as the title and the status as the description, full detail, due, order, creator and created time, the history (created, done with note, cancelled) in Bangkok time, and the photos through the shared `AssignmentPhotos` (Brief and Proof groups, `?assignmentPhoto=` viewer). It has no footer. A missing id renders nothing.

### Submitting

Both sheets use `useTaskSubmit`. The `requestId` is a `crypto.randomUUID()` made when the sheet opens. Buttons are disabled while photos are prepared and while saving, and the sheet cannot be closed while saving. A photo that cannot be prepared (too large after resizing, unreadable) is refused in the sheet with a message. Outcomes are classified from the gateway error's `status` and `code` (`classifyTaskSubmitError`):

- Success: the store applies the returned row, the sheet closes and the draft is gone.
- Definite rejection (a 4xx except 408 and 409, for example `INVALID_INPUT`, `FORBIDDEN`, 413): a tinted notice in the sheet, the draft stays editable and the next submit uses a new `requestId`.
- Ambiguous failure (network error, timeout, 408, 5xx or `INVALID_RESPONSE`): the draft locks read-only and the warning notice offers Retry (the identical payload and `requestId`) or Discard; the payload is never edited and resent under the same key. The list also reloads in the background.
- 409 on Done (closed elsewhere, or the same key with a different payload): the sheet closes, the list reloads, and the message shows on the row, or at the top of the list when the row is no longer listed. If a background reload shows the task done while the Done sheet is locked, that counts as success.
- 409 on New (the same key with a different payload, only possible through a bug): the notice shows in the sheet, the draft unlocks, the next submit uses a new `requestId` and the list reloads.

## Refresh

The list reloads every 30 s while the page is mounted (skipped while a write is in flight) and when the tab becomes visible again; the overdue state and the due pill are recomputed on each tick.

## Files

- `src/features/agents/pages/PersonalAssignmentsPage.vue` owns loading, the sections, the staff filter, row actions and the overlays.
- `src/features/agents/components/`: `TaskRow`, `TaskSection`, `TaskStaffFilter`, `TaskSheet`, `TaskTabField`, `TaskPhotoField`, `TaskNewSheet`, `TaskDoneSheet`, `TaskDetailSheet`.
- `src/features/agents/composables/`: `useTaskOverlay`, `useTaskSubmit`, `useTaskDraftPhotos`, `useTaskPhotos`.
- `src/features/agents/utils/`: `task-display.ts`, `task-due.ts`, `task-submit.ts`.
