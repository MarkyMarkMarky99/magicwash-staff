# Garment detail

For signed-in accounts, a scanner-gun `MWG-<tagId>` scan on any non-public page outside Intake,
department work, Packaging and Logistics opens this view in the app-level full-screen overlay
`?scannedGarment=<tagId>`. Prefix matching ignores case; the eight-character ID keeps its case.
The scan checks registration with one item lookup, without preloading garments, and passes that row
to the view through its optional `initialGarment` prop so the view does not read it again. A missing tag
shows "Tag not registered" through the app notice and opens nothing; a lookup error asks staff
to try again. Other code kinds and bare IDs are ignored outside work pages.
The overlay keeps the underlying page and its draft mounted. It passes neither `orderId` nor
`readonly`, so photos save to shared garment history. Another garment scan replaces the open
garment. Back closes the pushed overlay entry; closing a refreshed deep link removes its query
with replace. Navigation to another page replaces the overlay entry.


`/garments/:tagId` opens a registered garment with the normal app header and Back. The same
`LaundryItemDetailView` is used in a full-screen overlay on Order Intake, keeping its unsaved draft
in place. The layout follows `.user/item-detail-design/zone-5.html` using the app's theme tokens.
The standalone page is excluded from KeepAlive so an inactive copy cannot react to the Intake
view's photo or picker query, and returning to it reloads its garment.

`/garments/:tagId?order=<orderId>` opens the garment for one order. The page passes `order` to the
view as `orderId`; a blank value counts as absent. `LaundryItemDetailView` also takes `readonly`:
the Intake overlay sets it, which hides the Add photo action because the order does not exist yet.
Changing the garment type stays available there.

The registration photo fills a large rounded square with the WashQueue-style TAG sticker. The title
uses the Items catalog's English display name, falling back to its stored Thai name; the Thai name
also appears underneath. A missing type reads "Uncategorized" in the warning colour. The borderless
pencil opens the existing item picker. A selection patches the garment with `itemId` and the standard
`currentActor()` actor. The title changes after success; errors remain visible and can be retried by
selecting again. In Intake, success also updates that garment's draft item id and regroups the paper.

The two-column metadata card shows Customer, Registered, Wash program, Last seen, and a full-width
Note. Missing values use "–". Dates show `d MMM yyyy HH:mm` in Bangkok. Last seen is the latest start
or completion timestamp among this garment's live tickets across every order.

Order history comes only from live JobTickets for this garment: one row per distinct `orderId`,
dated by its earliest ticket `createdAt`, sorted newest first, then descending order id on ties.
Rows show that date without service labels or order ids. The newest row has a lime place stamp
when its tickets have an In Progress department (plus "now"), otherwise the first Pending department
(plus "next"). Without either, no stamp appears; order status is not read. One accordion row opens
at a time. An empty history reads "Not in any order yet" after tickets have loaded; until then the
history section is absent.

With `order`, the history section is titled "This order" and lists only that order's row. If the
garment has no live ticket for that order, an InlineNotice reads "This garment is not in
this order" in place of the list, and the Add photo action is hidden. The notice appears only after
tickets load; adding to that order also waits for its ticket membership to be known.

Photos with an empty order id, other than Registration, are shared garment history. When any exist,
a "Garment history" card sits above the order history in both modes: a three-column grid, newest
first, each tile labelled with its capitalised type, opening the shared PhotoViewer.

Each expanded panel starts with that order's defect thumbnails, then the garment's tickets sorted by
step number. Completed dots are dark green, In Progress dots are lime with a ring, and future dots
are hollow. Started and completed events display their own timestamp and staff member; Pending
steps read "Not started yet". Cancelled tickets are labelled as cancelled. Deleted records are ignored.

The header, right of the title, copies the corporate count sheet's photo controls
(`LaundryItemPhotoControls`). On the left sits a stack of up to three tilted paper thumbnails of the
photos the album shows for the current mode, newest on top, with a badge holding the photo count; it is
hidden when there are no photos. Until the photo list arrives, the stack shows the registration
image without a count badge. Shared history and defect thumbnails appear when photos arrive. Photos captured in the current visit appear in it at once, above the
saved ones. Tapping it opens the album. On the right a lime `StickerFab` (`size="sm"`, label "Add",
aria-label "Add photo", glyph `add_a_photo`) opens the type menu; it is hidden when adding is not
allowed (`readonly`, or `order` with the garment not in that order), and the stack stays. While a photo
uploads or saves it shows the saving state ("Saving").

The album is a route-owned `DetailOverlay` titled "Photos · N" (`garmentDetail=album`). Registration,
Defects, Before and After sections appear only when nonempty, with a three-column square grid.
The registration image is included even when it has no separate photo row, without adding it again
when its URL already appears in Registration. Other tiles carry their order's earliest-ticket-date chip,
or "–" if the order date is unavailable. All thumbnails open the shared PhotoViewer. With `order`
the album holds only Registration, shared history and that order's photos; without it, every photo.

Add opens `LaundryItemPhotoTypeMenu`, a dropdown anchored under the button with the look and behavior of
the Intake capture menu (tap outside or Escape closes). A line above the items reads "Saves to: This
order" with `order`, otherwise "Saves to: Garment history". The items come from the contract enum minus
`REGISTRATION` (Defect, Before, After today; a new value appears by itself), each with an icon
(`report`, `photo_camera_back`, `photo_camera_front`, otherwise `photo_camera`) and a hint ("Damage or
stain", "As received", "After cleaning", none for other types).

Picking a type opens the camera directly, route-owned as `garmentDetail=camera:<TYPE>` (for example
`camera:DEFECT`), so Back closes it. `CameraOverlay` has no title. Each Add takes exactly one photo:
the first capture closes the camera at once, as the Intake document capture does. The capture starts a
Firebase upload through `useGarmentPhotoUploads` and shows at the front of the header stack with the
shared `UploadStateOverlay` (spinner while uploading, error glyph when failed). The state lives in
`useLaundryItemPhotoCapture`. Each photo is independent: another Add can be opened while earlier photos
upload or save.

When the upload is done the photo is saved with one create call (`POST /api/laundry-item-photos`:
`photoType` the chosen type, `orderId` from the URL or null, no note), then the page's photos reload and
the local capture is dropped without deleting its file. Failures show an `InlineNotice` under the header
with a Retry button and a dismiss control, per photo:
- Upload failed: warning "Photo did not upload." Retry re-runs the upload and then saves. Dismiss drops it.
- Save failed: error with the server message. Retry resends the same request. The uploaded file is kept
  while a retry is possible and deleted only on Dismiss.

Leaving the page with unsaved photos deletes their files, except photos whose save is in flight. The server rejects an `orderId` the garment is not linked to (400 "Garment is not in this
order") and any `REGISTRATION` photo. Notes are not part of this flow.

The album, type picker, camera and viewer use the `garmentDetail` query (`album`, `type`,
`camera:<TYPE>`, `photo:<id>`); `order` is never removed by closing them.
Opening pushes a history entry; swiping photos replaces it. Close uses Back only for entries opened
by this view; a refreshed deep link removes its query with replace. Intake uses `intake=item:<tag>`
for the outer overlay and pushes it over the row sheet. Back restores the row sheet; if changing type
emptied the old row, it shows the changed garment's new row. Refreshing an Intake garment deep link
can reload the garment, but cannot restore the page-only draft.

Only the garment row blocks rendering: a loading message precedes it, and lookup failures or
missing/deleted garments show an error with Retry. A matching `initialGarment` row renders immediately;
route and Intake opens without that prop read the garment themselves. Photos and tickets load in
parallel in the background, each with its own InlineNotice on failure, leaving the rest of the page
usable. Ticket reads go through the JobTickets store. Photos and tickets use a 1,000-row limit.
No OrderGarments or OrderForm reads are made.

Items load only when the Items store is empty. Wash programs use their store's existing loaded and
in-flight guards; staff load only when `!staff.loaded`. Their failures appear as separate InlineNotices.
The garment detail response supplies `customerName` for the page and the app-wide scan overlay.
A missing name displays `–`. Changing garment type preserves the displayed name when applying the PATCH
response. Request ids prevent stale garment, photo and ticket responses
from updating a different tag or a disposed view.

Pure derivations are covered by `tests/web/unit/features/laundry-items/utils/laundry-item-detail.dry-test.ts`.
Mocked load decisions and background state are covered by
`tests/web/unit/features/laundry-items/laundry-item-detail-load.dry-test.ts`.
