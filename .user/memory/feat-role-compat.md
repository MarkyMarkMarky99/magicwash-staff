# feat/role-compat

- Plan: `docs/plans/gateway-permission-table.md` (Codex advisor PASS); this branch = step 1 only.
- Pair: MagicwashAI branch `feat/role-compat` (worktree `C:\MagicwashAI-role-compat`, based on `feat/app-server-pilot`).
- Next: owner OK to merge/push + deploy webapp; MagicwashAI deploy uses the pilot override command.
- MagicwashAI merge will touch `src/appointments/service.js` / `src/team-agents/configs.js`, which hold another session's uncommitted edits on MagicwashAI main.
- After deploy: owner assigns roles in the Staff sheet (step 2); then step 3 cutover.
- Draft table: artifact slug b7242a99-9f17-4cf6-975e-632e007f14df, db doc `permissions/v4` v10.
