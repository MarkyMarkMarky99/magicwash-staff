# One entry point: every read and write goes through the Vercel API

Status: proposal, 2027-01-02. Nothing here is approved for building.

## Goal

Every program that reads or writes shop data calls the webapp-vue API. The gateway identifies the
caller and checks permission before any data moves. No program uses Apps Script or a sheet directly.

This replaces the earlier idea of the browser reading straight from Supabase.

## Already in place

- The gateway resolves each caller to a StaffId (Firebase, staff key or agent key) and checks the
  permission table in `shared/permissions/permission-table.ts`.
- MagicwashAI writes, and the invoice print server, already use this API.

## What still goes around it

| Caller | Path today | Target |
|---|---|---|
| `portal` module in this API | Public; answers with no sign-in | Customer sign-in |
| LINE app (`webapp-react`, project `magicwash-liff`): reads | Its own `/api/gviz` proxy, no sign-in check | `portal` routes |
| LINE app: writes | Its own `/api/write` and slip check, then Apps Script | New customer routes |
| Apps Script web apps | Deployed with `ANYONE_ANONYMOUS`; no caller check in `doPost` | Switched off |
| MagicwashAI price and classification reads | Public GViz | `/api/price-list`, `/api/items`, `/api/laundry-items` |
| Python `scripts/` | GViz, Apps Script, service account | API with an agent key, or retire |
| This API's own sheet reads | Unauthenticated GViz, so workbooks must be link-readable | Authenticated reads, then private workbooks |

The hourly Supabase mirror and the one-off scripts are maintenance jobs with a service account. They
stay direct until the move to Supabase makes them unnecessary.

## Findings that set the order

- On 2027-01-02 production answered `GET /api/portal/invoices` and `GET /api/portal/orders` with 200
  and full-size bodies, with no sign-in and no filter. `customerId` is optional in the contract.
- No branch of `webapp-react` references the portal routes, so no known caller breaks if they close.
  Production request logs were not checked.
- The LINE app calls `liff.getProfile()` and sends the LINE user id as plain data. The server cannot
  prove who sent it. LINE ID tokens can be verified on the server.

## Steps

1. Owner's decision, 2027-01-02: not now. Close the `portal` routes until customer sign-in exists. `delivery-tracking` stays public, since a
   customer opens it by scanning a bag tag.
   Steps 2 and 3 are now planned in `customer-login.md`, which does not wait for this step.
2. Add customer sign-in to the gateway: verify the LINE ID token, map it to a CustomerID, and allow
   only that customer's own rows. A customer is never a StaffId and has a separate short route list.
3. Move the LINE app: reads first, then booking, registration and slip payment. Keep today's rules,
   including the duplicate-booking check, the address copy and the notifications. Then remove
   `/api/gviz` and `/api/write` from the LINE app.
4. Move the MagicwashAI reads and any Python script still in use. Give each its own key.
5. Switch off the Apps Script web apps one at a time, after their execution logs show no callers.
6. Make this API's GViz reads authenticated, then turn off link sharing on the workbooks.
7. Move storage to Supabase, table by table, using `supabase-repository.md`.

## Open decisions

- Invoice links sent in LINE: must the recipient be the linked customer, or may anyone holding the
  link open it (for example an accountant)? The second needs an unguessable link, not the invoice number.
- Which Python scripts and Apps Script services are still used.
