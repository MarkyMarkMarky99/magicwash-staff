# feat/sakura-confirm-cards

- Plan and owner rules: `docs/plans/sakura-confirm-cards.md`.
- Three parts, released together after the owner approves:
  - API: this branch.
  - LINE app: `C:\MagicwashGemini\webapp-react-appointments`, branch `feat/appointment-requests`.
  - Bot: `C:\MagicwashAI-sakura-cards`, branch `feat/sakura-confirm-cards`.
- Before release: the team closes stale open orders, because any open order blocks a new pickup request.
- Before release: one live run with test customer KLX, then the owner's LINE account only.
- Release order: LINE app and API together, since the live app still says a booking is confirmed.
- Owner still has to approve `appointments.md` and the changed lines in `knowledge.md` and `communication.md`.
