# AI reads API contracts and calls the API itself — plan

Status: built 2026-12-09 (owner-approved). Implements the 2026-12-07 decision: an AI is a
staff member with its own key; it reads the API contracts and calls the API; the gateway permission
table is the only control. Scope of this round: the Secretary only.

## Webapp (Vercel)

- New route `GET /api/contracts`, a module in `server/api/route-registry.ts` (no new `api/` file).
- Allowed for every role; returns only the routes `can(callerRole, method, path)` allows.
- Response: `{ routes: [{ method, path, summary, query, body, response }] }`, schemas as JSON Schema.
- Route list = the permission table rows, so the catalogue cannot list a route the table does not know.
- New catalogue file maps each `METHOD path` to a one-line English summary and its Zod schemas from
  `contracts/` (null where a route has no schema yet).
- Zod 3 → JSON Schema with the `zod-to-json-schema` package.
- Dry test: every permission-table route has a catalogue entry, so a new route cannot ship undocumented.

## MagicwashAI (Secretary)

- Two new operations beside the existing ones:
  - `api-contracts`: `GET /api/contracts` with the Secretary's own key.
  - `api`: `{ method, path, query, body }` sent to `/api/<path>` with the Secretary's own key.
- `api` input checks: method GET/POST/PUT/PATCH/DELETE; path is relative under `/api`, no `..`, no host.
- A non-GET `api` call is a write: it goes through the existing write gate and the write log
  (target = method + path + returned id).
- The gateway decides; a 403 is reported to the user as "my role does not allow this".
- New skill `webapp-api`: read `api-contracts` first, then call `api`.
- Keep internal ops (tickets, score, assignments, messages), reminders, shop notes and `writes`.
- Keep the old fixed webapp operations this round; retire them after the generic path is proven.

## Not in this round

- Department agents, the appointments agent and the classifier keep their fixed calls.
- An on-behalf-of header (which person asked the AI) — the API has none today.
- Changing any role: the admin owners' Secretaries stay `customer_service` (can create customers,
  cannot edit customers or create invoices).

## Done when

- Mark's Secretary reads `api-contracts` and fetches customer KLX (`cbcc555a`) via `api` with 200.
- The same Secretary calling `PATCH /customers/cbcc555a` gets 403 and says so.
- Creating a real new customer is tested only with the owner's OK (it adds a row to Customers).
- Webapp typecheck + dry tests pass; MagicwashAI `npm test` passes; deployed and chat-tested.
