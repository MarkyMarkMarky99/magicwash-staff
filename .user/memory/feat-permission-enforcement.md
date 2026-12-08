# feat/permission-enforcement
- Base: `feat/staff-key-signin` 8da2e137; plan `docs/plans/gateway-permission-table.md` step 3.
- Pairs with MagicwashAI `feat/staff-keys` (per-account `x-api-key`, `SECRETARY_STAFF_KEYS`).
- Web dry tests: only main-baseline failures remain.
- Open: owner decides Tuesday delivery rule (AI-only rule removed, none for anyone now).
- Open: Chats/AI gateway accept only Firebase tokens, so they fail under QR sign-in.
- Cutover needs: roles+departments set (step 2), keys issued for AI rows, `STAFF_SESSION_SECRET` in Vercel, MagicwashAI env keys.
- Not browser-tested per role; not deployed.
