# feat/staff-key-signin

- Plan: `docs/plans/gateway-permission-table.md` section "API key sign-in for Staff accounts"; branched from `feat/role-compat` (merge that first).
- Live sheet: `Credentials` tab created 2026-12-08 in the Staff spreadsheet; owner row `b8624701` holds a real key hash from the localhost test.
- `STAFF_SESSION_SECRET` set in Vercel Production + Preview 2026-12-08 (separate random values); local `vercel dev` ignores new vars in `.env*` files, so the test used a wrapper that injects it.
- Gap: Chats / AI gateway still send only the Firebase token, so they fail under QR sign-in until MagicwashAI accepts staff sessions.
- Plan says no Staff API key in production before enforcement (step 3); owner decides release timing.
