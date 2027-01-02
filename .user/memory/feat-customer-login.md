# feat/customer-login
- Two branches with this name: this repository and `C:\MagicwashGemini\webapp-react` (worktree `.claude/worktrees/customer-login` in each).
- Plan and environment variables: `docs/plans/customer-login.md`; behaviour: `docs/features/customers/customer-login.md`.
- Verified: unit tests, real Firebase sign-in, read-only comparison with live orders and invoices, browser run with a fake LINE client.
- Not tried: real LINE sign-in, a real registration or booking, real Telegram and LINE notices, slip upload through the new check.
- Owner: Storage rules, environment variables in Vercel, confirm the 19 legacy LINE accounts (backfill dry run lists them), check rich menu links.
- Cutover order: owner steps, release API, backfill, release LINE app, switch off customer and appointment create/update in the Apps Scripts, last import, backfill with `--cutover`.
- Set `INVOICE_LINK_LEGACY_CUTOFF` far ahead until MagicwashAI billing notes use `GET /api/invoices/:id/link`; they still build number links.
- Two empty test users `customer:...` remain in Firebase Authentication; the service account may not delete users.
- Next: phase 2 slips, phase 3 linking with Telegram approval, phase 4 bot links.
