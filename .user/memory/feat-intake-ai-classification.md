# feat/intake-ai-classification

- Worktree: `.claude/worktrees/intake-ai`, based on origin/main; dev server launch config `vercel-intake` (port 3104).
- Plan: `docs/plans/intake-ai-classification.md` (owner-agreed 2026-12-02).
- Done: UI round — disposable-tag capture, AI waiting state with a mock service, Approve FAB, header menu (Print tags, Cancel order).
- Built (uncommitted to main): MagicwashAI `classify-intake-photos` (local commit 16dfdac, Docker not rebuilt) and webapp backend + wiring; needs a live test with test customer `cbcc555a`.
- Open: Cancel order has no confirm yet (decide when it cancels a real PENDING order); row-sheet tiles show no tag caption; gun scan only registers when the Tag field has focus (check with a real gun).
- `docs/features/orders/order-intake-form.md` still describes the old flow; rewrite with the backend round.
