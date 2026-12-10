# Staff profile

`/staff/:staffId` (`StaffProfilePage.vue`) shows one staff member's work score in standard minutes,
built from WorkTransactions. For admins, the staff list opens it for every row except a pending one,
which opens the edit form. Non-admins open the profile for every row. Only admins get an Edit link to that form.

The page reads `GET /api/work-transactions` for the last 14 Bangkok days (today included) every
time it is shown (the endpoint is in `NEVER_CACHE`; a new Bangkok day moves the period), and
computes everything in `src/features/staff/utils/staff-performance.ts`. Until that read succeeds
the results area shows a loading line or the error with Retry, never empty results. Minutes and job counts
include correction rows: a VOID lowers both, an ADJUSTMENT changes minutes only. The name and
details come from the prefetched staff list. Daily and weekly rankings exclude assistants using
the credited StaffId.

The member's departments show as small chips under the subtitle (same English labels as the task rows; nothing renders when there are none).

The page is the same dark report layout as the Orders report (`docs/features/orders/order-report.md`),
built from the shared report components in `src/shared/components/reports/`. The pull-to-refresh scroll
region reloads the scores and the assignments. A floating Day and Week pill is pinned to the bottom
(the view is local state; Day opens first). Top to bottom: the header (avatar, name, subtitle,
department chips, the "Staff actions" menu), the caption "Last 7 days · from – to" (no arrows: the
page only reads 14 days), then one of two views:

- **Day**: a lime label naming the selected day, then a ring of the day's minutes against the 7-day
  average of worked days (capped at a full circle; the note under it gives the exact percentage) beside
  three cards: jobs completed, rank among every staff member with minutes that day, and the 7-day
  average. Under it the seven-day picker (minutes per day; today selected first; a day is always
  selected), then "By task" (minutes by department, with jobs) or "No completed jobs this day."
- **Week**: the 7-day total against the previous 7 days, minutes per day as bars (today in lime), and
  "All staff" ranking every member's 7-day total with this profile highlighted.

## Secretary chat

Admins can choose **Open assistant** from the Staff actions menu to view the employee's Secretary
chat. See [Admin view of a staff member's Secretary](../agents/agent-chat.md#admin-view-of-a-staff-members-secretary).

## Open assignments

A card "Open assignments" closes both views, listing the member's open assignments from
`GET /agents/personal/assignments?status=open&staffId=<id>` through `useStaffOpenAssignmentsStore`
(`src/data/team-agent/`). It reloads on every visit and on pull-to-refresh. Admins see it on any profile
and pass the profile's `staffId`; a staff viewer sees it only on their own profile and calls without
`staffId` (the gateway rejects another id); other viewers and every `device` account see nothing, and
no request is made. Visibility rules live in `assignmentAccess` (`src/features/staff/utils/staff-report.ts`).

The card header carries a lime "Tasks" button that opens the [Tasks page](../agents/tasks-page.md) at
`/agents/personal-assignments?staff=<staffId>` (a push). The card stays visible when there are no open
assignments and then shows only its header and the button. A failed read shows a quiet "Could not load
assignments" line with Retry inside the card. Each item is the shared `AssignmentCard`, with its photo
thumbnails (`AssignmentPhotos`) when it has any, without the assignee line. For admins a tap on an item
opens the same filtered Tasks page; for staff the cards are not tappable. Staff land on their own tasks
(the page ignores `?staff` for employees).

Only signed-in StaffIds earn minutes, so names come from `useStaffStore().nameOf`; an unknown id
shows as itself. Department labels are English; tickets whose id prefix is unknown show as Other.

## Preferred language

Admins see a "Preferred language" card (`StaffPreferredLanguageSection.vue`) on the profile of every
active admin or staff member. It is a Thai / Burmese / English
choice (`FormOptionGrid`, compact) read and saved through `usePreferencesStore` (MagicwashAI
`/preferences`; see [Direct chat](../agents/direct-chat.md#preferred-language-and-unread)). The language
drives the translation each person reads in direct chats. It reloads
on every visit; a failed read shows "Could not load the preferred language" with Retry, a failed save
"Could not save the language".
