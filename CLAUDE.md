# Frontend Documentation Index

Read the canonical document for the area you change. Do not duplicate its rules here.

When a behavior, architecture decision, convention, contract, or verification rule changes, update
its canonical document under `docs/` in the same change. If documentation conflicts with the
implemented behavior, correct the canonical document rather than adding a competing rule here.

## Architecture

- [Project structure, technology, path aliases, and dependency direction](docs/architecture/frontend/project-structure.md)
- [Feature structure, data flow, state/API ownership, and shared-code placement](docs/architecture/frontend/feature-structure.md)
- [App startup, route guard, and preloaded data](docs/architecture/frontend/app-startup.md)
- [MagicwashAI (`C:\MagicwashAI`, the AI service), AI gateway client and task contracts](docs/architecture/ai-gateway-client.md)

## Conventions

- [Coding and TypeScript](docs/conventions/coding.md)
- [Components](docs/conventions/components.md)
- [Naming](docs/conventions/naming.md)
- [Contracts and the API/DB boundary](docs/conventions/contracts/README.md)
- [API contract schemas](docs/conventions/contracts/api.md)
- [Datetime and cross-runtime code](docs/conventions/datetime.md)
- [Colors](docs/conventions/colors.md)

## UI patterns

- [Forms](docs/design/patterns/forms.md)
- [List pages](docs/design/patterns/list-pages.md)
- [Navigation and route-owned overlays](docs/conventions/navigation.md)
- [Price list item images](docs/design/price-list-images.md)
- [Price list form](docs/design/price-list-form.md)
- [Price list browse](docs/design/price-list-browse.md)
- [Price list picker flow](docs/design/price-list-picker.md)
- [Order photo library](docs/design/order-photo-library.md)
- [WashQueue](docs/features/wash-queue/wash-queue.md)
- [Corporate order form](docs/features/orders/corporate-order-form.md)
- [Order intake form](docs/features/orders/order-intake-form.md)
- [Active Orders page](docs/features/orders/active-orders.md)
- [Register Garments page](docs/features/laundry-items/register-garments-page.md)
- [Garment detail page](docs/features/laundry-items/laundry-item-detail-page.md)
- [Agent chat](docs/features/agents/agent-chat.md)
- [Tasks page](docs/features/agents/tasks-page.md)
- [Stock-take](docs/features/stock-take/stock-take.md)
- [Appointment schedule order](docs/features/appointments/schedule-reorder.md)
- [Appointment sheet sync](docs/features/appointments/sheet-sync.md)
- [LINE customer login](docs/features/customers/customer-login.md)
- [Customer sheet sync](docs/features/customers/sheet-sync.md)
- [Account link requests](docs/features/customers/link-requests.md)

## Verification

- [Type checking and tests](docs/conventions/verification.md)

## Backend

The serverless backend lives in `api/` and `server/`.

- [Backend project structure](docs/architecture/backend/project-structure.md)
- [Backend module structure](docs/architecture/backend/module-structure.md)
- [Backend service layer](docs/architecture/backend/service-layer.md)
- [Backend persistence](docs/architecture/backend/persistence.md)
- [Backend operations, contracts, validation, and verification](docs/architecture/backend/operations.md)

## Operational rules

- Session continuity is governed by `.claude/rules/memory.md`. Before every commit, update
  `.user/memory/MEMORY.md` in accordance with that rule.
