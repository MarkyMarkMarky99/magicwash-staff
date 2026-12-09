# Role permission cutover (live 2026-12-09)
- Rollback: Vercel instant rollback to `magicwash-staff-oazncg62q` (pre-enforcement; no key sign-in, MagicwashAI must pause).
- AI accounts: 10 Secretary rows (admin owners → customer_service) + AI-classifier/appointments/washing/ironing/team-agents; keys in MagicwashAI `.env` / `.env.secretary`.
- Deactivated: device row `5f12ec47`, legacy `AI` row.
- After deploy: set MG `32c97f5f` → `intake`, Mehm `b04e08ea` → `delivery`.
- Later: delete `AI_SERVICE_KEY` and `SECRETARY_PROXY_KEY` from Vercel once no rollback is needed.
- Open bug (owner: leave for now): sign-out clears the session but stays on the page.
- Untested: Finish closing UI, order-detail buttons on an open order, production per-role browser check.
- MagicwashAI: the LINE OA/operator work that sat uncommitted on main is saved on branch `wip/line-oa-operator` (7fa16b5).
