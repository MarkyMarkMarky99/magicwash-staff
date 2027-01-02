# Appointment sheet sync

Supabase `app_data."Appointments"` is the source of truth when `APPOINTMENTS_STORE=supabase`. The LINE
customer app still books into the Appointments sheet and reads its list from there.

`POST /api/appointments/sheet-sync` keeps the two together. A scheduled task on the shop PC calls it every
five minutes.

- A sheet row whose `AppointmentID` is not in Supabase is imported unchanged. This covers LINE bookings and
  the Python booking script.
- Every other difference is resolved in favour of Supabase and copied to the sheet, so customers see the
  current status and the LINE "already booked" check works. An edit made by hand in the sheet is overwritten.
- A row that fails to import is listed in `failed` and does not stop the others. More than 50 new rows in one
  run is refused, because it means one side was read wrong.
- It answers 409 while appointments are stored in the sheet.

To go back to the sheet: run the sync once, set `APPOINTMENTS_STORE=sheet`, and redeploy.

Remove this route, the task and the sheet copy once the customer app uses this backend.
