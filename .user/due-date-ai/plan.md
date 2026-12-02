# AI due-date rescheduler — plan v3 (not approved by owner)

## Decision rule — pure module in MagicwashAI `src/appointments/due-date-rule.js` (runs in the service, no LLM)
Dates canonicalized first (GViz Date(), serial, ISO); invalid → ask. Open orders only. The whole appointments collection is paged with no date cutoff and indexed locally.
1. Live (PENDING/CONFIRMED/IN_TRANSIT) DELIVERY or PICKUP_DELIVERY rows whose linked ids (`deliveryOrderIds`, plus scalar) contain the order:
   one distinct date → expected E; several → ask.
2. Else any unlinked live DELIVERY or PICKUP_DELIVERY for the customer dated on or after receivedDate → ask.
3. Else recurring with `returnsWithPickup: true`: E = first recurring weekday after receivedDate (no Tuesday, no exception, ≤ endDate).
   `clear` only if a live PICKUP row exists on E, AND no other live/completed/no-show/cancelled PICKUP row for that customer lies in (receivedDate, E),
   AND no cancelled/no-show PICKUP row on E. So a moved, cancelled, skipped or extra pickup → ask.
   Also ask when a live PICKUP of that customer in [E, E+7] is on a non-recurring weekday, or any recurring day in [receivedDate, E+7] holds two or more live PICKUP rows (a moved pickup whose old day was refilled). A same-day-as-received extra live PICKUP also asks.
   If no row on E: E > today+7 → `wait` (silent, rows not created yet); otherwise ask.
   `pickupOrderId` on the shortlisted row (detail read) that names a different order is fine (that is the next order); no check.
4. Else noref (silent, counted). Recurring without the flag and due not on a recurring weekday → ask.
Downgrade clear→ask: E <= today; E > receivedDate+31 ; rule-3 gap <2 or >8 days; blank due.
recurring.json validated at load (array, weekdays 1–7, exceptions, boolean flag, endDate; one customer must not have mixed flags): invalid → rule 3 off for the whole run and reported.
AGENTS.md: the 08:00 creator honours `endDate`; moved occurrence needs no extra record because rule 3 asks on it.

## Authorization at the write
The due-date POST is sent by the MagicwashAI *service*, not by the script. Listener operations:
- `POST /due-dates/check` any turn, read-only.
- `POST /due-dates/run` no arguments; only when capability's turn is a running system `daily` turn with slot 08:15/20:15; service reads mode;
  report mode returns the check only. Dates come from the rule, never from the caller. Cap 20, sequential, stop at first unknown/stock-take rejection.
- `POST /due-dates/set` {orderId, dueDate} and `/due-dates/unlock` only on an authenticated admin turn; allowed dates today..receivedDate+31.
Scripts `due-dates.mjs check|run|set|unlock` are thin callers.
Credential: separate key DUE_DATE_SERVICE_KEY, in Vercel and the MagicwashAI service env only, not in any agent envAllowlist. Gateway accepts it (timing-safe, x-service-key) only for this exact POST, staff identity AI; AI_SERVICE_KEY is NOT accepted there. Service reads keep AI_SERVICE_KEY.
Secretary path untouched.

## webapp: POST /api/work-orders/:id/due-date
itemActions['due-date'].collection, POST only. DUE_DATE_SERVICE_KEY allowed for exactly this method+path (AI key rules unchanged). updatedBy from the authenticated staff.
Whole mutation in withStockTakeFreezeGuard. Body {expectedDueDate, dueDate}. Fresh header and ticket reads (readFresh), dates canonicalized incl. serials
(extend a local helper; normalizeSheetDate stays compatible), calendar-valid.
Open status else 409. Fresh stored must equal expectedDueDate, always, else 409 {currentDueDate, certainty:'rejected'}. dueDate == expectedDueDate is an explicit repair: sync differing tickets, header untouched, bounds skipped (overdue allowed).
Bounds: today <= dueDate, receivedDate <= dueDate <= receivedDate+31.
Otherwise existing eligible tickets (not deleted, not Cancelled) that differ, then header. Response {orderId, previousDueDate, dueDate, ticketsUpdated}.

## Ledger — `/app/logs/appointments/due-dates.json`, service-owned, existing atomic save
orderId → {firstSeenDue, lastDue, locked?, pending?: {from:A, to:B}}; baseline once per newly seen order.
First-ever run (no ledger) baselines all orders as `baseline:true`: reported, never auto-changed by run (set works).
Stored due != lastDue with no pending → locked (human). Lock stays until admin `unlock`; `set` does not clear it but is allowed.
Before POST: save pending. After confirmed success: lastDue=B, clear pending, save, then publish result event.
Every rejection raised before any write carries certainty:'rejected'; only that clears pending. Everything else (5xx, timeout, no certainty) is unknown: keep pending.
Reconcile pending {from A,to B} before rules, run/set only (report mode just reports). The endpoint is the fresh read: POST A→A (repair).
 - ok (header A): if B still clear, send A→B normally (pending kept until confirmed); else pending cleared, normal rules.
 - 409 current B: POST B→B; ok → lastDue=B, pending cleared, order LOCKED (authorship uncertain), reported.
 - 409 current C: POST C→C to repair tickets, header preserved, lock, clear pending on ok, reported.
 - anything unknown: keep pending, report, try next run.

## Agent/scheduler
dailySlots ['08:00','08:15','20:00','20:15'] with dailyPrompts and per-slot labels (enqueue + history rendering). Prompt: run `due-dates.mjs run`, short Thai report,
changed before→after, ≤10 questions, pack day (due−1 of confirmed due) today/past flagged; nothing → one line. Service emits attempt/result action events
('change-due', orderId identity, before/after text). Mode env DUE_DATES_MODE=report|auto, read by the service only, default report.
recurring.json: optional returnsWithPickup,endDate; backfill in live notes only for customers whose note says admin confirmed "รับพร้อมส่งคืน", list approved by the owner first. Separate step (startup preserves notes).
Codex thread untouched.

## Tests
Rule: moved pickup with two weekdays, cancelled pickup, unlinked delivery, wait, recreated Monday + pickup moved Mon→Thu, invalid recurring, date formats. Service: gate (staff, 08:00 slot, 20:00 slot, admin), report mode no POST, lost response then header A/B/C, stock-take stop, cap.
webapp: gateway (exact path/method), conflict, closed order, bounds, ticket success + header failure then retry, stored==dueDate repair, serial dates.

## Rollout
webapp deploy → MagicwashAI rebuild (report) → KLX live test of set → owner reviews 3–5 days → DUE_DATES_MODE=auto.

## v4 additions (override the above on conflict)
- Moved pickups: each check/run stores in the ledger appointmentId→date for PICKUP rows of flagged customers (last 45 days onward). A row whose id now has a different date adds its old date to movedDates[customerId]
  (kept 45 days). Rule 3: any moved-from date in (receivedDate, E] → ask, even if the old day was refilled (Mon→Thu move with one live row on each day is a required test).
  Scheduled check runs also in report mode, so the snapshot exists before auto. A row created and moved between two scans (≤12 h) is an accepted limit.
  Also reschedule.mjs/AGENTS.md: when the agent moves a recurring pickup it adds the old date to that entry's exceptions, so 08:00 does not refill it.
- Conflict codes in details.reason, all certainty 'rejected': DUE_CHANGED (currentDueDate), ORDER_CLOSED, OUT_OF_RANGE; stock-take keeps error code STOCK_TAKE_ACTIVE. Only DUE_CHANGED enters the B/C paths.
  For a pre-existing pending: ORDER_CLOSED → report "ticket dates may differ" once, retire pending and entry. STOCK_TAKE_ACTIVE → keep pending, stop batch. A fresh A→B with STOCK_TAKE_ACTIVE (nothing written) clears its new pending and stops.
- Batch bounds: listener starts run/set as one job per service (second call → 409 busy while in flight, across turns) and returns a job result; script polls `GET /due-dates/job` (15 s client timeout per poll).
  Job deadline 5 min from start (turn budget checked in runtime.js and smaller of the two used); before each POST: capability not revoked, turn still running, deadline not passed, else stop.
  POST timeout 60 s; a timed-out POST leaves pending and stops the batch. Recovery after a service restart needs nothing special: pending is on disk.
- One ledger writer: `check` never writes. Snapshots, baselines, locks are saved by scheduled `run` (both modes). run/set/unlock share the single job guard. Ledger has explicit `baselineDone: date`; `run` in auto mode sends nothing until it is set by a completed earlier run. `set` before baseline is done seeds that order only.
