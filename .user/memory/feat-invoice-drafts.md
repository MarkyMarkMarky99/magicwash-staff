# feat/invoice-drafts

Plan: `docs/plans/billing-agent-invoice-writes.md` (Stage 2).

- Webapp: `/invoice-drafts` POST/PUT/DELETE (soft delete header) and admin approve; table export v16.
- Owner artifact "Magicwash permissions by role" is already at v16 (billing gets the three draft writes).
- Not deployed. Next: MagicwashAI agent writes drafts through `/invoice-drafts`, then deploy both and test one real draft.
