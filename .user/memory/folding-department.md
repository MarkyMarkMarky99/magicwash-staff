# Folding department — open items

- Waiting for the owner's list of folding staff, then add Folding to their Staff departments.
- Old active WASH orders have no Folding ticket: run `scripts/one-off/backfill-jobtickets-folding.ts --write` after owner OK, with no open stock-take.
- Owner: update G Drive `JobTicket.json`, `WorkRates.json`, `Staff.json`, `StockTakeEntries.json` with the Folding value.
- Not tried on prod: a real Folding scan, and the Folding zone in a stock-take.
