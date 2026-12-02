# Brief — new order intake page, 2 HTML prototypes

Write TWO self-contained files:
- `C:\MagicwashGemini\webapp-vue\.user\intake-form-design\variant-a.html`
- `C:\MagicwashGemini\webapp-vue\.user\intake-form-design\variant-b.html`

Each file: one HTML file, inline CSS and JS, no build step. Allowed external resources only: Google
Fonts link below and Tailwind is NOT used — write plain CSS. All UI text in English. No real photos:
draw photo placeholders with inline SVG or CSS (a simple garment/document/scale icon on a tinted
background, each tile a different tint) so the page looks populated.

Viewport: a phone, 390 px wide. On desktop centre a 390×844 phone frame on a grey background.

Do not edit any other file. Do not spawn subagents.

## App context

Magicwash is a laundry shop staff app (Vue 3). This page is a NEW full-screen order-intake form,
built from the existing "corporate order" form's look. Staff create an order for a customer and
photograph things. Look at the reference screenshot of the existing customer card:
`C:\Users\Asus\AppData\Local\Temp\claude\C--MagicwashGemini-webapp-vue\57910810-9f14-49e9-aa37-265dbd9802f0\images\1.png`
(open it with your image-reading tool). Keep that card's style exactly: white card, 2px dark-green
border, uneven corner radii, hard offset shadow, lime "Customer" tab rotated -3deg, due-date calendar
tile rotated 2deg on the right.

### Design tokens (use these exact values as CSS variables)

```
--color-primary:#00564b; --color-on-primary:#fff; --color-primary-container:#007a69;
--color-secondary-container:#eef6d3; --color-on-secondary-container:#3f5a06;
--color-surface:#f8fafa; --color-on-surface:#073f38; --color-on-surface-variant:#5f7772;
--color-surface-container-low:#f2f4f4; --color-surface-container:#eceeee;
--color-surface-container-high:#e6e8e8; --color-outline-variant:#cae0dc;
--color-error:#c94e3d; --color-warning-container:#fef3c7; --color-on-warning-container:#78350f;
--color-info-container:#dcecf3; --color-on-info-container:#0c4a63; --color-lime:#b2df26;
fonts: headline "Noto Sans Thai", Manrope; body/label "Noto Sans Thai", Inter
```

Fonts:
`<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;500;600;700;800&family=Manrope:wght@400;500;600;700;800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">`
Icons: `<link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=block" rel="stylesheet">`
used as `<span class="material-symbols-outlined">photo_camera</span>`.

### Existing page shell to copy (both variants)

- Header: full-width dark green (`--color-primary`) block, padding `16px 16px 36px`, white text,
  overflow hidden. Decoration: a large ring top-right (`250px` circle, `32px` border of lime at 17%
  opacity, positioned `top:-100px; right:-130px`) and a solid lime `38px` dot near the bottom-right
  (`right:30px; bottom:-14px`) with a faint second dot offset `-22px -11px`.
- In the header: small label "NEW LAUNDRY INTAKE" (10px, 800, uppercase, letter-spacing .12em, colour
  `--color-secondary-container`), title "New order" (23px, 800, tracking -0.03em), and a round close
  button (×) top-right, white outline on dark.
- Below the title, `margin-top:22px`, the customer card (see "Customer card").
- Body: `margin-top:-16px`, `border-radius:16px 16px 0 0`, background `--color-surface`, padding
  `16px 16px 28px`, overlapping the header bottom.
- Section header style: title 17px 800 `--color-on-surface`, subtitle 12px `--color-on-surface-variant`,
  optional action on the right.
- Footer fixed at the bottom: white 95%, top border `--color-outline-variant`, soft green shadow
  upward, two pill buttons 52px tall side by side: "Discard" (white, 2px primary border, primary text)
  and "Save order" (primary fill, white text), both bold.
- Sticker button style (for the camera button): lime background, `--color-primary` icon, size
  46×46, border-radius `17px 20px 17px 19px`, box-shadow `4px 4px 0` dark green
  (`color-mix(in srgb, #00564b 70%, black)`), rotated -7deg; on press scale .92 and shadow shrinks.
- Photo preview style: small card 34×46, 2px primary border, radius `7px 9px 7px 8px`, white,
  shadow `2px 2px 0` dark green, image covered.

## Content

Sample data:
- Customer: "CRYO - GAYSORN", sub "GAYSORN · Corporate".
- Order name: "Weekly staff uniforms". Note: "2 white shirts have coffee stains — pre-treat."
- Service type: Wash & Iron. Options: Wash & Iron (WSIR), Iron only (IRON), Dry clean (DRCL),
  Wash & Fold (WASH).
- Received Sat 24 Oct, due Mon 26 Oct, turnaround chip "2 days".
- Photos taken so far: Garments 6, Document 1, Weight 1, Customer assets 2.

### Customer card (both variants)

Same card as the screenshot, now also showing the order:
- Left column: customer name (14px, 800, primary), customer sub (11px, variant colour), then a thin
  dashed divider, then order name (13px, 700) with the service type as a small pill next to it
  (secondary-container background, on-secondary-container text, 10px 800), then the note on one line,
  11.5px, variant colour, ellipsis if long, with a small `sticky_note_2` icon before it. At the bottom:
  "Received **Sat 24 Oct** · [2 days]" exactly like the screenshot.
- Right: the DUE calendar tile exactly like the screenshot.
- A small `edit` icon (16px, variant colour) in the card's top-right corner, left of the tile, hinting
  the card is tappable.
- Tapping anywhere on the card opens the **Order details overlay**.

### Order details overlay (both variants)

A sheet that slides up from the bottom over a dark scrim (rgba(0,0,0,.45)), top radius 24px, white,
max height 90%, scrollable. Header: drag handle bar, title "Order details", close ×.
Fields (labels 12px 700 variant colour, inputs 48px tall, radius 12px, 1.5px outline-variant border,
focus border primary):
- Customer — read-only row showing name and sub with a lock icon (not editable here).
- Order name — text input.
- Note — textarea, 3 rows.
- Service type — 4 selectable chips in a 2×2 grid, each with icon + name + code small
  (`local_laundry_service` Wash & Iron, `iron` Iron only, `dry_cleaning` Dry clean,
  `water_drop` Wash & Fold); selected chip: primary border 2px, secondary-container fill, check icon.
- Received date and Due date — two date inputs side by side; under them the turnaround chip updates
  live ("2 days"); if due is before received, the chip turns warning colours with "Due before received".
- Footer of the sheet: "Cancel" (outlined) and "Done" (primary). Done writes the values back into the
  customer card (order name, note, service pill, dates, due tile, turnaround) and closes. Cancel
  discards changes.

### Camera button and capture menu (both variants)

- The camera button is the sticker button with icon `photo_camera` only (no text label).
- Tapping it opens a menu with four choices, each a row with icon, title, one-line hint, and the
  current count on the right:
  - `checkroom` **Garments** — "Scan tag, then photograph" — 6
  - `description` **Document** — "Slip or customer form" — 1
  - `scale` **Weight** — "Bag on the scale" — 1
  - `diamond` **Customer assets** — "Items found with the laundry" — 2
- Choosing a row shows a short toast "Camera: Garments" (no real camera) and adds one placeholder
  photo to that category, updating every count and the preview stack.
- Tapping outside closes the menu.

### Preview stack (both variants)

Left of the camera button: up to 3 overlapping photo preview cards (the style above), each next one
offset 6px right and 3px down and rotated slightly differently (-4deg, 2deg, 6deg), the newest on top,
plus a small round count badge (total photos, e.g. 10) on the top card's corner (primary fill, white,
10px 800). Tapping the stack opens the **Photos bottom sheet**.

### Photos bottom sheet (both variants)

Slides up from the bottom (transform translateY, 260 ms ease-out) over a scrim; top radius 24px;
drag handle; title "Photos" with total count; close ×. Photos are grouped by the four categories, each
photo a square tile with rounded corners (10px); garment tiles also show their 8-character tag (e.g.
`6UFMN6LY`) in a small dark label at the bottom. Tapping a tile does nothing in the prototype. A
category with no photos shows "No photos yet" in variant colour.

### Body below the header

- Section header "Photos" with subtitle "10 photos · 4 types" and, in variant A only, the camera
  controls as its action (see variant A).
- Under it, a 2×2 grid of category summary cards (icon, name, count, last photo thumbnail placeholder),
  counts update live. Tapping a card opens the Photos bottom sheet scrolled/filtered to that category.
- Under that, an info strip (info-container colours, `auto_awesome` icon):
  "After you save, AI sorts the garments into order items for you to check."

## The two variants (only these parts differ; everything else is identical)

### Variant A — controls in the section header, menu drops down, sheet with tabs

- The preview stack + camera button sit as the right-side action of the "Photos" section header
  (stack left, camera right), like the existing slip controls.
- The capture menu is a dropdown card anchored under the camera button, aligned to its right edge,
  width 280px, white, radius 16px, 2px primary border, hard shadow `4px 4px 0` dark green; rows
  separated by thin outline-variant lines; opens with a 150 ms scale-from-top-right animation.
- Photos bottom sheet: a row of 4 tab pills at the top (Garments 6 · Document 1 · Weight 1 ·
  Customer assets 2), horizontally scrollable; selected pill primary fill white text; below, a 3-column
  grid of only the selected category. Opening from a summary card selects that tab.

### Variant B — floating controls above the footer, menu opens upward, sheet with sections

- The preview stack + camera button float bottom-right, 16px above the footer, inside a white rounded
  capsule (radius 999px, 2px primary border, hard shadow) that holds stack then camera. The "Photos"
  section header has no action.
- The capture menu opens UPWARD above the capsule as a vertical list of 4 separate pill buttons
  stacked bottom to top (speed-dial), each pill white with 2px primary border, icon + title + count
  badge, appearing one after another with a 40 ms stagger; the scrim behind is light
  (rgba(0,0,0,.25)).
- Photos bottom sheet: all four categories as stacked sections in one scroll, each with a sticky
  section header (icon, name, count) and a 3-column grid. Opening from a summary card scrolls to that
  section.

## Quality bar

- Every interaction above must work in the browser (overlay open/close, Done/Cancel, chip select,
  live turnaround, menu open/close, adding a photo, stack update, sheet open with correct tab/section).
- No horizontal scroll at 390 px. Respect the footer: content and floating controls never hide under it.
- Keep the existing look; do not invent new colours or a different style.
- When done, report the two file paths and anything you could not do.
