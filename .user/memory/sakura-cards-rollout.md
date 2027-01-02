# Sakura confirm cards: rollout

- Plan and owner rules: `docs/plans/sakura-confirm-cards.md`.
- Owner approved 2027-01-02: API and LINE app for everyone, chat cards for the owner's LINE account only.
- Bot code: `C:\MagicwashAI-sakura-cards`, branch `feat/sakura-confirm-cards`, not merged to MagicwashAI main; deploy the LINE Worker from there.
- Worker switches: `CUSTOMER_CARDS_ENABLED`, `CUSTOMER_CARDS_TESTERS`; an empty tester list opens cards to every customer.
- Turn cards off: redeploy with `CUSTOMER_CARDS_ENABLED:false`, or roll back to version `599cb83e-c03b-4f58-860d-99cdeacedbdb`.
- Next: owner's trial in LINE, reply time, then the owner decides on everyone.
- Any open order blocks a new pickup request; the team still has to close stale open orders.
- The LINE app has no move or cancel buttons yet; the API supports both.
