---
last_audited: 2026-09-16
audit_sources:
  - contracts/customers/customer-api.schema.ts
  - contracts/shared/module-api-contract.ts
  - contracts/invoices/invoice-api.schema.ts
  - docs/architecture/backend/operations.md
---

# API Contracts

API contracts define the public frontend/backend boundary for each feature.

Location:

`contracts/<feature>/<feature>-api.schema.ts`

## Structure

```text
<feature>ApiContract
├── query
│   └── list        required
├── request         optional
│   ├── create      required when request exists
│   └── update      required when request exists
└── response
    ├── list        required
    ├── detail      optional
    ├── create      optional
    └── update      optional
```

Each contract must satisfy `ModuleApiContract` from:

`contracts/shared/module-api-contract.ts`

Each `query`/`request`/`response` slot holds Zod schemas, plus any API-facing enums those schemas reference.

Field requirements inside `create` and `update` are feature-specific. Check the owning feature schema.

## Rules

- Use Zod as the contract source of truth.
- Define every feature as `<feature>ApiContract satisfies ModuleApiContract`.
- If `request` exists, include both `create` and `update`; there is no `delete` slot.
- Keep API fields application-facing; do not expose physical Sheet structure.
- The invoice list returns the shared paginated envelope with a real total.
- `GET /api/invoice-items` lists live issued invoice lines in the same envelope, with a default page size of 50 and a maximum of 500.

Invoice draft creation and replacement use the strict invoice creation shape with a
server-assigned invoice number. Their responses include the draft status and calculated totals.
Deleting a draft soft-deletes its header and returns its invoice number and deletion confirmation.
Approval returns the issued status and whether order linking and view refresh succeeded.

Customer login, customer views and invoice-link contracts live in `contracts/customer-auth`,
`contracts/customer-app` and `contracts/invoice-links`. Customer routes take their owner from the
session. See [LINE customer login](../../features/customers/customer-login.md).

## Boundary

API Contract ≠ DB Contract. DB ↔ API mapping belongs to the owning backend module or service. Do not import DB contracts into frontend code.

Full boundary rules: [./README.md](./README.md)

The Packaging Confirm action uses
`contracts/packaging-bags/packaging-bag-api.schema.ts`; its create/response slots describe
`POST /api/packaging-bags/confirm`, and unused list/update slots are `z.never()`.
The shared bag-tag print request in `contracts/bag-tag-prints/bag-tag-print.schema.ts` now carries
nullable `weightKg`, nullable integer `itemCount` (1–999), nullable `employeeName`, and Bangkok `packedAt`.
At least one quantity must be non-null. Employee names are trimmed, limited to 100 characters,
and reject Unicode control characters (Cc). Its barcode
uses `MWB-<orderImageId>` while the QR keeps the tracking link.
Garment print `tags[].tagId` uses `laundryTagPrintedCodeSchema` (`MWG-` plus eight alphanumeric
characters); `laundryTagIdSchema` remains the unprefixed, case-sensitive sheet ID.
See [Packaging Confirm](../../features/packaging/confirm.md) for the complete action contract.

## References

- `docs/conventions/contracts/README.md`
- `docs/conventions/contracts/db.md`
- `docs/conventions/naming.md`
- `docs/architecture/backend/service-layer.md`
