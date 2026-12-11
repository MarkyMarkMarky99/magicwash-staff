# feat/invoice-items-route

Plan: `docs/plans/billing-agent-invoice-writes.md` (Stage 1).

- Webapp side committed: `GET /invoice-items` (issued-only), phone search on `/customers`, role `billing`, table export v15 (billing reads everything, writes nothing).
- Owner artifact "Magicwash permissions by role" is already at v15 (written 2026-12-11).
- MagicwashAI side (น้องออกบิล on webapp API) not done yet.
- Not deployed. Cutover order is in the plan: deploy webapp, switch Staff row `AI-billing` to `billing`, check key, deploy MagicwashAI.
- `AI-billing` Staff row and `WEBAPP_KEY_BILLING` exist; row role is still `customer_service` until cutover.
