# Customer sheet sync

Supabase `app_data."Customers"` is the source of truth when `CUSTOMERS_STORE=supabase`.
The LINE app still registers new customers in the Customers sheet. Registration claims
labels from the CustomerIDMapping sheet in both store modes.

`POST /api/customers/sheet-sync` is available to Customer Service, Delivery, and admins.

- New sheet IDs are imported as-is, with number cells in text columns converted to strings and date serials converted to calendar values.
- Blank IDs are skipped. Numeric IDs other than eight digits and rows that fail to import are listed in `failed`.
- Supabase wins for existing rows. Changes and Supabase-only rows are copied to the sheet with text columns protected from Sheets coercion.
- The endpoint returns 409 in sheet mode or if more than 50 new rows would be imported in one run.

To go back to the sheet, run the sync, check that `failed` is empty, set
`CUSTOMERS_STORE=sheet`, and redeploy.
