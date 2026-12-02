# Plan — Packaging by-day mode

Goal: Packaging staff see which day each order must be packed and can look back at what was packed
on a day. The existing show-all mode stays exactly as it is. Packaging only.

## Rules (agreed with the owner)

- Pack day = order due date − 1 day, every day of the week (no Tuesday exception).
- Pending tab: pack day. In Progress tab: date of `startedAt`. Completed tab: date of `completedAt`.
- All tab: tickets whose pack day, started date or completed date is that day, each once.
- The rule is per ticket: an order may appear on several days with different garments.
- Unfinished work never carries over to today. It stays on its day and can be started late from there;
  once started it belongs to the day it was started.
- Appointments are not used.
- Completed history stays viewable for any past day.

## Design

1. URL: `?date=YYYY-MM-DD` turns the mode on; missing or invalid means show-all. A calendar icon button
   in the list header toggles it, opening on today. Changing status/group keeps `date`.
2. `DateTabs` (existing, unchanged) renders above the status tabs only in by-day mode. Month arrows go
   to the first day of the month, as on the order list page.
3. One pure matcher, `ticketMatchesDay(ticket, filter, date)`, in `shared/job-tickets/` and used by the
   server selection, the visible tickets and every tab count. A status tab first requires that current
   status, then its date: Pending dueDate − 1, In Progress startedAt, Completed completedAt. ALL is the
   union over id, each ticket once; startedAt is ignored while Pending. It takes already-normalized
   civil dates: each caller uses its existing `normalizeSheetDate`.
4. Server: `department-work` takes an optional `date`, a real calendar date validated by the contract;
   the client loader passes it. Without it nothing changes. With it, the same single sheet read is
   filtered to orders having any live, non-Cancelled ITEM ticket matching ALL for that day, and returns
   the department's live non-Cancelled tickets of those orders. No new endpoint, sheet or column.
5. Store: `loadDay(department, date)` keeps only the last requested day: date, ids, loading, error,
   request id. A late response for another date is dropped. If a start/advance/complete succeeded while
   it was loading (one write counter), the response is dropped and reloaded once, so it cannot restore
   an old status. After invalidation it waits for the running request to settle before fetching, as the
   department load already does. Rows merge into the shared `rows`. No per-day cache.
6. Page: candidates = department list ∪ loaded day by id, used for the list, rings, card totals, the
   whole-order Start/Complete counts, scan matching and queue restore; the day filter applies only to
   what is listed and counted on tabs. So scanning another day's garment works and the queue survives
   date changes. The queue key stays department + status.
   Day loading and error join the list's loading/error (a failed day never looks empty). Day reloads on
   date change, activation (including Back from Bags), retry, pull-to-refresh and invalidation.
   In by-day mode the whole-order Start button shows only on Pending, where the order's Pending garments
   all share that pack day; it is hidden on All. Admin Complete keeps its whole-order scope and dialog.
7. Order card in by-day mode: when all the order's Packaging ITEM tickets are Completed, show
   `Packed <date>` on its own line under Due, from the latest completedAt (date only; owner asked for it).
8. Due date edits: today editing an order does not update its existing tickets. When the validated
   request contains `dueDate`, `WorkOrderService.update` first writes it to the order's live,
   non-Cancelled JobTickets through `updateMany`, then saves the header. If the ticket write fails the
   whole edit fails with the normal error and the header is untouched, so the form still holds the new
   date and Save works again. If the header then fails, the same retry fixes both.
   A successful order edit also invalidates job-tickets.

## Not in this round

Overdue group, carry-over, appointment or self-collection data, day badges, per-day cache, other
departments, per-move notices (the existing start/advance notice is used).

## Known limits

- Past Completed days hold bulk closures, so old packed dates are not real packing dates.
- The department list keeps its existing one-hour freshness for changes made on other devices;
  pull-to-refresh reads both lists.

## Tests and docs

Unit tests for the matcher (including GViz `Date(...)` values), the server `date` selection, store stale-response
handling and due-date sync;
update `docs/features/job-tickets/department-work.md`; typecheck, vite build, browser check.

## Evidence (live sheet, 2026-12-02)

JobTickets due_date, started_at and completed_at are typed date/datetime columns and every non-empty
Packaging value is `Date(...)`; no text formats. No In Progress Packaging ITEM ticket lacks started_at.
All 98 open Packaging orders match the order header's due date, so no repair is needed.
