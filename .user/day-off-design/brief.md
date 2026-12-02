# Brief — staff day-off booking page, HTML prototype

Write ONE self-contained file at the path given in your task message. One HTML file, inline CSS and
JS, no build step, plain CSS (no Tailwind). Allowed external resources: only the Google Fonts links
below. All UI text in English; staff names stay as given. Do not edit any other file. Do not spawn
subagents.

Viewport: a phone, 390 px wide. Nothing may overflow or scroll horizontally at 390 px. On desktop,
centre a 390×844 phone frame on a grey background.

## Role

Act as a small-studio product designer: find a visual idea that comes from this subject (a shared
shop rota on the back-room wall, shifts, a laundry shop with 6-7 staff), not a generic template.
Spend boldness in one place; keep the rest disciplined. Copy is design: plain verbs, sentence case,
buttons say what they do ("Book Thursday off", not "Submit").

## App context

Magicwash is a laundry shop staff app (Vue 3, mobile first). This is a NEW page where a staff member
picks their weekly day off. Rules the UI must make obvious:
- Each staff member gets 1 day off per week (Monday-Sunday).
- Only 1 person can be off on any day. First to book gets it.
- Staff can book from tomorrow up to 14 days ahead.
- Staff CANNOT cancel or change a booking themselves; only an admin can. Say this where it matters
  ("Need to change it? Ask an admin.") — no cancel button for staff.

### Design tokens (use these exact values as CSS variables)

```
--color-primary:#00564b; --color-on-primary:#fff; --color-primary-container:#007a69;
--color-secondary-container:#eef6d3; --color-on-secondary-container:#3f5a06;
--color-surface:#f8fafa; --color-on-surface:#073f38; --color-on-surface-variant:#5f7772;
--color-surface-container-lowest:#fff; --color-surface-container-low:#f2f4f4;
--color-surface-container:#eceeee; --color-surface-container-high:#e6e8e8;
--color-outline-variant:#cae0dc; --color-error:#c94e3d; --color-error-container:#ffdad6;
--color-on-error-container:#93000a; --color-warning-container:#fef3c7;
--color-on-warning-container:#78350f; --color-success-container:#dcfce7;
--color-on-success-container:#14532d; --color-info-container:#dcecf3;
--color-on-info-container:#0c4a63; --color-lime:#b2df26;
```
No other colours. Lime is for focus rings and highlights on dark surfaces.

Fonts:
`<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;500;600;700;800&family=Manrope:wght@400;500;600;700;800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">`
headline: "Noto Sans Thai", Manrope; body/label: "Noto Sans Thai", Inter.
Icons: `<link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=block" rel="stylesheet">`
used as `<span class="material-symbols-outlined">event_busy</span>`.

### Existing page shell (keep it)

- Header: full-width dark green (`--color-primary`) block, padding `16px 16px 36px`, white text,
  overflow hidden. Decoration: a large ring top-right (250px circle, 32px border of lime at 17%
  opacity, `top:-100px; right:-130px`) and a solid lime 38px dot near the bottom-right
  (`right:30px; bottom:-14px`) with a faint second dot offset `-22px -11px`.
- In the header: small label "STAFF" (10px, 800, uppercase, letter-spacing .12em, colour
  `--color-secondary-container`), title "Day off" (23px, 800, tracking -0.03em), and a round back
  button top-left or close button top-right, white outline on dark.
- Body: `margin-top:-16px`, `border-radius:16px 16px 0 0`, background `--color-surface`, padding
  `16px 16px 28px`, overlapping the header bottom.
- Section header: title 17px 800 `--color-on-surface`, subtitle 12px `--color-on-surface-variant`.
- Primary buttons: pill, 52px tall, primary fill, white bold text. Secondary: white, 2px primary
  border, primary text.

## Sample data (use exactly)

- Today: Wednesday 28 Oct 2026. Signed in as **Ploy**.
- Staff: Ploy, Somchai, Nok, Ann, Lek, Bee, Mint.
- Bookable: Thu 29 Oct → Wed 11 Nov.
- Week 26 Oct-1 Nov: Mon 26 Nok (past), Tue 27 Lek (past), Fri 30 Somchai, Sun 1 Ann. Ploy has no
  day off this week yet → free bookable days: Thu 29, Sat 31.
- Week 2-8 Nov: Ploy booked **Tue 3 Nov** (her own). Mon 2 Bee, Thu 5 Mint, Sat 7 Somchai.
  Ploy cannot book another day this week.
- Week 9-15 Nov: Wed 11 Ann. Mon 9, Tue 10 free. Thu 12-Sun 15 outside the 14-day window.

## States the prototype must show (make them reachable by clicking; JS is fine)

1. Default view with the three weeks / the current week and a way to switch weeks.
2. Every day state is distinct at a glance: past, taken by someone (show their name), mine,
   free + bookable, free but blocked because I already have a day off that week, outside the window.
3. Tap a free bookable day → confirm step (sheet or inline) → "Book Thursday 29 Oct off" → success.
4. Conflict: clicking "Sat 31" fails as if someone booked it a second earlier — show a clear error
   ("Bee just took Saturday. Pick another day.") and the day turns taken.
5. Week where I already have a day off: show it clearly with "Need to change it? Ask an admin."

## Your variant

See the task message for which layout concept to build. Build that concept; do not switch to a
different one.

Report back in 2-3 sentences: the design idea you chose and why, then confirm the file was written.
