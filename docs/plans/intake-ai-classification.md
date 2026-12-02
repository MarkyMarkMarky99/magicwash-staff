# Plan — one-page Intake Order with AI grouping

Status: **webapp-vue backend and page wiring implemented**, following the 2026-12-02 owner agreement. Live verification and the separate MagicwashAI implementation remain outside this worktree.

## Why

The shop has never used permanent tags; every order gets new paper tags. The current Intake Order
page only accepts garments registered beforehand on Register Garments, so it is unused, and the
MagicwashAI classifier reads only `LaundryItems`, so it never sees the photos staff take every day.
Daily work runs on the old flow (New Order → order detail → "Register photo and tag" →
`LaundryPhotos`), where staff choose the item line before each photo.

## Owner decisions (2026-12-02)

1. One page: print tags, scan a tag, take one photo per garment. No Register Garments step.
2. Data lands like the old flow: `OrderForm` + `OrderItemForms` + `LaundryPhotos` (tag + order
   item), so order detail, the photo library and departments read it unchanged.
3. The draft **is** a `PENDING` order: each photo is written to `LaundryPhotos` as soon as it is
   taken, so nothing is lost if AI, the PC or the phone fails. No device-side draft.
4. After photos are taken, **one** MagicwashAI run classifies all photos. No batching (each run
   pays a harness cold start). MagicwashAI gets the data and decides how to work; no method rules.
5. While it runs the page shows that AI is analysing, so staff know it has not frozen.
6. Results group garments by item; garments AI is unsure of stay in **Uncategorized** for staff.
7. Save becomes **Create Order**: it writes the item lines, links the photos to them, and sets the
   order to `APPROVED`, which provisions job tickets with the existing approve code.
8. AI never creates orders, changes status, or writes sheets — it only returns suggestions.
   AI down or failed = everything stays Uncategorized; staff continue by hand.

Claude's minor decisions (same day):

9. The `PENDING` order is created when the first garment photo is saved, not when the page opens.
10. Discard sets the order to `CANCELLED`; its photos stay.
11. A `PENDING` intake order can be reopened from order detail ("Continue intake"). AI suggestions
    are not stored; on reopen staff run AI again for garments without a type.
12. Removing a garment soft-deletes its `LaundryPhotos` row (`deleted_at`).
13. No "AI" mark on suggested garments in this round.

## Flow

1. Staff open Intake Order (customer page → "N orders" → Intake Order). Order fields as today.
2. **Print tags** button (shared `TagPrintConfirmDialog`, same as Register Garments).
3. Camera: scan tag → take photo → next garment. Each photo uploads to Firebase, then is written to
   `LaundryPhotos` (`order_id`, `item_id` = tag, `image_url`, no `orderitem_id`). The first write
   creates the `PENDING` order header. A tag already in this order is refused; nothing else is
   looked up.
4. Staff close the camera. When every garment is written, the page sends **one** request with all
   garments that have no type and were not analysed yet, and shows "AI is analysing N photos · m:ss".
5. The page polls for the result. Each garment gets the suggested `itemId`, or stays Uncategorized.
   A type staff set by hand is never overwritten.
6. Staff check the rows and move Uncategorized garments with the existing row sheet / item picker.
7. **Create Order** (disabled while Uncategorized has garments, any write is pending, or AI is
   running) → writes `OrderItemForms` lines, sets each photo's `orderitem_id`, updates the header
   fields, then sets `APPROVED` (tickets provisioned from `LaundryPhotos`).
8. Garments added after a run (camera reopened) go into a new run when the camera closes again.

## Design — MagicwashAI

New task `classify-intake-photos` (the existing `classify-laundry-items` and its `orderIds`
trigger stay as they are, unused by this flow).

- Input `{ garments: [{ tag, imageUrl }] }`, 1–300 garments, tags unique, image URLs must be this
  project's Firebase Storage URLs.
- Background task: `POST /tasks/classify-intake-photos` → `202 { runId }`.
- **New** `GET /tasks/runs/:runId` → `{ status: 'running' | 'done' | 'failed', results? }`. Only the
  actor who started the run may read it. Results kept with run history.
- Run folder like `classify-laundry-items`: `garments.json`, `items.json` (active Items), downloaded
  `images/`. `AGENTS.md`: pick an item id per garment from `items.json`, `null` when unsure.
  Model and effort as the existing task (`gpt-6.1-sol`, medium).
- Output `{ results: [{ tag, itemId | null }] }`; unknown tags/ids and missing answers become `null`.
- **No writes** to sheets or the webapp API.
- Browser callers authenticate with the Firebase ID token, as chat does today.

## Design — webapp-vue

Backend:

- **Start / add garment** — creates the `PENDING` header on the first garment, then appends one
  `LaundryPhotos` row per garment. Checks: tag format, tag not already live in this order, Firebase
  Storage URL. The routes are registered under `/api/order-intakes`.
- **Remove garment** — soft-delete the `LaundryPhotos` row of a `PENDING` order.
- **Approve** (`POST /api/order-intakes/:orderId/approve`): body = header fields +
  `items: [{ itemId, tags }]` and `images`. Every live photo tag of the order must appear exactly
  once. Updates the header, writes `OrderItemForms`, batch-links `orderitem_id` on the photos,
  and saves document and belonging images before the existing approve path sets `APPROVED`.
- **Discard** — `PENDING` → `CANCELLED`.
- The intake path stops writing `OrderGarments` and `LaundryItems` and drops the registered /
  ownership / type checks.

Frontend (`src/features/orders/`):

- Entry: `{ tag, previewUrl, imageUrl, photoId, writeStatus, itemId, typeSource: 'ai' | 'staff' | null, analysed }`.
- Remove the registered-garment lookup and the "not registered" refusal from intake scanning.
- Camera: the shared `GarmentRegistrationCamera` in unassigned mode (scan + photo). DOCUMENT /
  BELONGING capture stays.
- Shared AI client call for submit + poll (the current `callAiTask` expects a synchronous envelope).
  First poll after 25 s, then every 5 s; stop after 10 minutes, leave garments Uncategorized with a notice.
- Route for reopening: `/orders/:orderId/intake` (loads the order and its photos); order detail
  shows "Continue intake" for `PENDING` orders that came from intake.
- No footer. Approve (the order-detail `OrderApproveButton`, bottom right, disabled with a short reason) replaces Create Order; a header menu (top left) holds Print tags and Cancel order (the old Discard).

Docs: rewrite `docs/features/orders/order-intake-form.md`; mark the intake part of
`docs/plans/order-intake-flow.md` superseded. Register Garments stays for future permanent tags.

## Risks

- One run for a large order (100+ photos) may take several minutes; staff wait at the counter.
  Measure on a real order before rollout.
- MagicwashAI runs on the shop PC; if it is off, every order is sorted by hand.
- One Sheets write per photo at staff pace (~5–10 s per garment) stays under the API quota; a burst
  of retries could hit it.
- Abandoned intake orders stay `PENDING` until someone discards them.
- Disposable tag ids are random and not stored at print time; a duplicate across orders is
  possible but unlikely (uniqueness deferred).

## Work items

| repo | item |
|---|---|
| MagicwashAI | `classify-intake-photos` task, run-result endpoint, AGENTS.md, tests |
| webapp-vue | intake backend: start/add/remove garment, submit → APPROVED, discard, contracts, tests |
| webapp-vue | Intake page: print, scan+photo camera, AI submit/poll + waiting state, reopen route, Create Order |
| webapp-vue | docs update, real-browser check on prod with test customer `cbcc555a` |
