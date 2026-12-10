# AI gateway client

## MagicwashAI

All AI work for this app runs in MagicwashAI, a separate repository at `C:\MagicwashAI` (its `README.md` covers setup and operation). It runs in Docker on the shop computer, bound to `127.0.0.1:3110`, and is reached through a Cloudflare tunnel at `VITE_AI_GATEWAY_URL`. MagicwashAI owns prompts, models, agent sessions and history, chat and image storage, translation and the AI-side data reads. This repository only relays requests to it and renders results. A change to AI behavior is made in MagicwashAI, not here.

## Client

The runtime client lives in repository-root shared/ai-gateway so the frontend and Vercel backend can use the same protocol. Its zod runtime contracts live in contracts/ai-gateway. Internal imports in these folders use relative paths with explicit .js extensions. Neither folder depends on Vue, Firebase, frontend environment variables, or browser APIs beyond fetch, FormData, Blob, AbortController and AbortSignal. Contract files export schemas; consumers declare their schema-derived type aliases locally.

The generic client handles authenticated task calls, JSON or multipart bodies, response-envelope validation, gateway error codes, cancellation and deadlines. Health checks return validated readiness information or null and never throw. A task wrapper validates its task-specific input and result. Callers send task names and input, never prompts; task instructions belong to MagicwashAI.

Frontend configuration and Firebase token retrieval live in src/shared/ai-gateway. An empty VITE_AI_GATEWAY_URL disables corporate slip reading without issuing requests. Feature code owns its workflow, image preparation, warnings and draft updates. The corporate form behavior is documented in [Corporate order form](../features/orders/corporate-order-form.md).

Gateway tests use injected fetch implementations and never contact a service. Shared-runtime tests run through tsx; frontend workflow and prefill tests use tsx with jsconfig.json, following [Verification conventions](../conventions/verification.md).

## Chat task

`shared/ai-gateway/tasks/chat.ts` calls `POST /tasks/chat` with a 95 s deadline and validates input/results using `contracts/ai-gateway/chat-api.schema.ts`. Input is `{ agentId, message, sessionId? }` for `register-customer` or `price-check`; messages are at most 4000 characters and may be empty only with images. Attachments are 0–3 JPEG/PNG images, at most 5 MiB each, with role `reference`. The client uses multipart when images are present and JSON otherwise.

The first turn omits `sessionId`; later turns send the returned ID with only new text and images. Results contain `agentId`, `sessionId`, `reply`, a nullable customer or price proposal, and top-level warnings. `SESSION_NOT_FOUND` (404) means the session expired or the gateway restarted; the Agents store clears its session so a retry starts a new chat. See [Agent chat](../features/agents/agent-chat.md) for image preparation and UI behavior.

## Team agent endpoints

`shared/ai-gateway/tasks/team-agent.ts` sends `POST /tasks/chat` with a team `agentId` through `callAiTask` and calls the `/agents/<agentId>/...` JSON endpoints through `callAiGatewayEndpoint`, which shares the base URL, Bearer token, deadline and error-envelope handling with `callAiTask`. Team requests use a 20 s deadline by default. A body wrapped in the success envelope is unwrapped. Billing history can carry a checked draft on the event's `proposal` field. See [Agent chat](../features/agents/agent-chat.md#team-agents).

The browser's team-agent service sends Secretary chat requests to `<gateway>/secretary` using
the signed-in staff member's Firebase Bearer token. This includes the admin's read-only view,
whose history requests carry the target StaffId. See [Secretary chat](../features/agents/agent-chat.md#secretary-chat).

### Personal assignment writes

`POST /agents/personal/assignments` takes `{ requestId, assigneeStaffId, detail, dueAt, photos? }`.
`POST /agents/personal/assignments/:id/done` takes `{ requestId, note?, photos? }`.
Both use a 45 s client deadline and return `{ assignment }` inside the gateway success envelope.
The assignment includes the full photo metadata and log. The client defaults a missing log to an
empty list and skips malformed entries. The gateway error envelope preserves the server message
and HTTP status for `CONFLICT` (409) and `PAYLOAD_TOO_LARGE` (413). See [Tasks page](../features/agents/tasks-page.md).

### Team agent event cards

Agent history events may include an optional, nullable `card` alongside their reply text. The
[Agent card contract](../../contracts/ai-gateway/agent-card.schema.ts) defines the supported card
shapes. The history parser keeps valid cards and converts invalid cards to `null` so the event and
its text remain available.

## Direct chat and preferred language

`shared/ai-gateway/tasks/direct-chat.ts` wraps the main gateway's `/direct` routes, with schemas in
`contracts/ai-gateway/direct-chat-api.schema.ts`. Inbox is `{ conversations }`. Before-history uses
message seqs and returns `highWater` and `readSeq`; after-history uses the journal cursor and
returns `translationUpdates`, `nextAfter` and `hasMore`. These are separate response contracts.
Translation states are `none`, `pending`, `done`, `unavailable`, `off`, with `to`, `text` and `same` when
provided. Message sends use JSON `{ text, clientId }`, or FormData with JSON field `request` and
repeated file field `images`. `callAiGatewayEndpoint` accepts FormData directly and leaves its
Content-Type unset so the browser supplies the boundary; existing JSON callers retain their behavior.
Image reads use `callAiGatewayBlob`. Translation uses a bodyless `POST /direct/conversations/:id/translate`
and returns results by message seq for the reader's batch. Direct-chat timestamps preserve the
upstream UTC ISO values.

`shared/ai-gateway/tasks/preferences.ts` validates `GET /preferences?staffId=<id>` and
`POST /preferences` with `{ staffId, language }`; both return `{ staffId, language }` and validate
owner identity. Schemas are in `contracts/ai-gateway/preferences-api.schema.ts`. Frontend
`src/data/preferences/` owns the service and store.

The direct-chat store owns only the inbox and one open thread, session/generation guards, retry
payloads, polling and revocable image URLs. See [Direct chat](../features/agents/direct-chat.md)
for exact UI/store/service APIs and verification commands. The visible DM page is currently a stub.

## Intake photo classification

`shared/ai-gateway/tasks/classify-intake-photos.ts` submits
`POST /tasks/classify-intake-photos` with `{ input: { garments: [{ tag, imageUrl }] } }`.
It sends one to 300 unique tags with Firebase Storage URLs from the configured project.
The gateway responds 202 with `{ runId }`. The client first polls `GET /tasks/runs/:runId` after 25 seconds, then every
five seconds until `done` or `failed`, or stops after ten minutes. A done response contains
`results: [{ tag, itemId }]`, where `itemId` may be null. Both requests use the staff
browser's Firebase ID token. Leaving the intake page cancels local polling. The intake
page merges suggestions and preserves manual assignments. See [Intake Order](../features/orders/order-intake-form.md).
