# fix/staff-display-labels

- Plan: `docs/plans/permission-gaps-display-labels.md` (Codex advisor PASS 2026-12-10).
- Done: points 1–4 (server customer labels on ticket lists and garment detail; Packaging names from ticket `itemId` + Items).
- Not done: point 5 (item-labels endpoint for photo library / gallery) — waits on group B photo decisions.
- Not verified: live check signed in as a `staff`-role account; preview build on Vercel.
- To measure: live Packaging `ITEM` tickets with a tag but empty `item_id` (they show `Item`).
- Done: role table v13 (artifact + `permissions-v4-v13.json`): Customer Service may `POST /package-transactions`, Intake may `PATCH /work-orders/:id` (Approve and full order edit).
- Group B decision 2026-12-11: other 403 buttons stay visible and show the server message; Gallery upload and garment-registration save now render it.
- Skipped for now: Garment detail buttons (Change type, add photo) — page barely used.
- Open: failed 403 photo saves leave an orphaned file in storage.
