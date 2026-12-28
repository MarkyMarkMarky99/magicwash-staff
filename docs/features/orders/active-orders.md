# Active Orders page

`/active-orders` is a read-only view of where every unfinished order is. No action on it changes a
status; status changes stay on the department pages. The menu entry "Active Orders" sits directly
below Orders. It needs `GET /active-orders`, held by the same roles as `GET /work-orders`.

## Stage

The API decides the stage and the browser never recomputes it. The input is orders with status
PENDING, RECEIVED, SUBMITTED or APPROVED and their ITEM-scope job tickets of Washing, DryCleaning,
Ironing, Folding and Packaging that are neither deleted nor Cancelled. The first matching rule wins:

- Not APPROVED: `BEFORE_APPROVE`.
- No counted ticket: `NO_JOBS`.
- A Washing or DryCleaning ticket not Completed: `WASHING`.
- An Ironing ticket not Completed: `IRONING`.
- A Folding ticket not Completed: `FOLDING`.
- A Packaging ticket not Completed: `PACKAGING`.
- Otherwise: `READY`.

An order is in one department at a time. `completedJobs` and `totalJobs` count the jobs of the
current stage only.

## Page

- Tabs: All, Washing, Ironing, Folding, Packaging, Ready. Before approve and No jobs yet appear only in All.
  Tab counts are taken after the search.
- URL: `tab` (`washing`, `ironing`, `folding`, `packaging`, `ready`; otherwise All) and `keyword`, both replace-only.
- Search: customer fields and order number.
- Order of the list: the server's, by due date with the most overdue first.
- Refresh: on activation, on returning to a visible tab, every two minutes while active and visible,
  and by pull-to-refresh. A timer tick is skipped while a load is running.
- A failed refresh keeps the last loaded list and shows a notice above it.

## Card

One card per order, the whole card linking to order detail.

- Left: `completed/total` with the caption `jobs`; a check for Ready; a dash for the stages without jobs.
- Middle: customer (the customer id when unknown), stage with a `Dry cleaning` badge when the order
  still has unfinished dry cleaning, then order number, service and piece count.
- Right: due date with an `Overdue`, `Today` or `Tomorrow` badge by the Bangkok day; a dash without a due date.
