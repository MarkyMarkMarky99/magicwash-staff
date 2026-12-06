# feat/secretary-merge

- Goal: one agent per staff member; the personal assistant retires into the Secretary (owner decision 2026-12-06).
- Webapp side: `GET /api/staff/:staffId/secretary-status` (service key), `scripts/enable-secretary-all.ts`, DM "via secretary" label, admin read-only `/agents/secretary/:staffId`, personal hidden with redirects.
- Partner branch: MagicwashAI `feat/secretary-merge` (worktree `C:\MagicwashAI-secretary-merge`); cut-over steps in its `docs/secretary-cutover.md`.
- Deploy this branch only at cut-over: it hides personal while MagicwashAI still routes assignments to personal until the flags flip.
- Cut-over order: deploy status route → enable-all script (writes live Staff sheet) → stop containers → migrate → flags → rebuild → deploy this branch.
- Not yet checked in a real browser: via label, admin read-only view, redirects.
