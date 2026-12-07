# feat/job-ticket-item-type

Goal: department job-ticket pages show garment type (catalog name) instead of the task code chip, and add a "By type" grouping.

## Done (committed on branch)
- JobTickets `item_id` (Items.id) added to db contract, field map, API schema (`itemId`).
- Approval provisioning copies `OrderItemForms.item_id` from the garment's linked order item; ORDER tickets null.
- G Drive `JobTicket.json` already has `item_id` (edited by Claude 2026-12-07).
- typecheck:api/web pass; `service-wiring.dry-test.ts` invoice `sku` failure exists on main too.

## Next
- Owner OK to deploy (held 2026-12-07: staff were scanning). Then: commit, merge to main, deploy.
- Right after deploy: Sonnet adds header `item_id` as column Z of JobTickets via Sheets API; writes fail until then. curl prod `/api/job-tickets`.
- Frontend on `feat/job-ticket-type-filter` (Sonnet, in progress; merge back before deploy): card shows `displayNameTh`; filter chips by catalog `itemType` (All + types present with counts + Unknown), works in By item and By order, `?type=` in route; no separate By type grouper (owner 2026-12-07).
- Open: backfill item_id on existing tickets? Not asked yet.
