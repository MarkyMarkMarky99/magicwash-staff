# Sakura confirm cards: registration and appointments in LINE chat

Status: rules settled by the owner on 2027-01-02; being built, not released.
Spans **W** = this repository (API) and **B** = `C:\MagicwashAI\work\onboarding-lab` (LINE bot Worker).

## Goal

A customer can register, book, move and cancel an appointment inside the LINE chat. Sakura only fills in a
draft. The program turns the draft into a LINE Flex card, the customer reads it and presses confirm, and only
that press saves anything.

## Who does what

- **Sakura (AI)** reads the conversation and returns what the customer wants plus the values they typed. Her only
  tool opens a skill file. She has no key or address for the shop API, and never says that something was saved.
- **Bot program (B)** keeps the draft in the chat room, asks the API to check it, builds the card from the
  checked values, and sends the request after a valid press.
- **Shop API (W)** identifies the customer from the LINE ID that LINE signed, checks every rule again and saves.
- **Customer** confirms.

## Skills, loaded only when needed (owner, 2027-01-02)

- Two files: `prompts/skills/customer-registration.md` and `prompts/skills/appointments.md`, in English to
  save tokens. Written by the owner with Codex on 2027-01-02; code follows their wording.
- Always in context: each skill's name and one line on when to use it. Nothing else.
- Sakura calls one read-only function, `open_skill(name)`, with the two names as the only allowed values. B returns
  the file text and asks the model again in the same turn. An ordinary question never pays for it.
- The opened text stays in the stored response chain. While a draft is open and the chain was restarted, B attaches
  the skill again by itself.
- This adds one model call to the first message of such a request. Replies take about 11 to 12 seconds today and
  the limit is 45, so it should fit; measure it before release.
- The appointments skill also holds the basic date and slot rules, so Sakura sends a request that is already valid.
  The program still checks them, and owns free slots, duplicate checks and saving.
- B must give Sakura the current Bangkok time as well as the date, or she cannot judge same-day slots.
- New customers are first asked whether they have used the shop before.

## Flow

1. The reply schema gains one `request` object: `action` (`none`, `register`, `book`, `reschedule`, `cancel`),
   `name`, `phone`, `address`, `email`, `date`, `slot`, `notes`. Empty means the customer has not said it.
2. B merges the values into the room's draft. Missing values are asked for in one message, never one by one.
3. Dates and time slots are offered as buttons from the API. Typed dates are also accepted.
4. Once complete, B asks the API to check the draft and shows the card with the values the API returned.
5. The card has **confirm** and **edit**. Its buttons carry only a random one-time code, not the values.
6. On confirm, B sends the stored draft. The API checks again and saves. A result card follows at once, as a free
   reply to the press.
7. On edit, the card stops working and the customer types the change. A new card replaces it.

A code works once, for 30 minutes, in the same chat room, and only for the latest card. LINE cannot remove an old
card from the chat, so pressing one answers that it has expired and saves nothing.

## The four cards

| Card | Shows | Saves on confirm |
|---|---|---|
| Register | name, phone, address, email, map pin and place instructions if sent | new customer, linked to this LINE account |
| Request a pickup | name, address, date, slot, notes | new `PENDING` appointment |
| Move | current date and slot, new date and slot | date and slot, status `PENDING` |
| Cancel | the appointment that will be cancelled | status `CANCELLED`; the row is kept |

With several upcoming appointments, a list of cards comes first and the customer picks one.

## Rules

- Registration uses the same service as the LINE app. A phone number already in the system never creates a second
  customer: the customer gets the existing link request, and the chat does not say whose number it is.
- An account on hold or waiting for approval cannot register, book, move or cancel.
- Booking allows day 14 and excludes Tuesdays. Pickup needs 1 hour before the slot and delivery needs 24 hours.
  An active pickup blocks another pickup, and an open order blocks new pickup requests. Deliveries are limited
  to one active delivery per open order. New delivery requests stay in the app in the first release.
- Moving and cancelling apply only to the customer's own `PENDING` or `CONFIRMED` appointment, before its day.
  Anything on the day itself goes to staff.
- If staff changed the appointment after the card was drawn, the press is refused and a fresh card is sent.
- A repeated press, or a press that LINE delivers twice, saves once.
- If the answer from the API is lost, B reads the state before telling the customer the result.
- Areas that need approval, minimum charges and special cases keep today's staff handoff.

## Work

**W**
- Bot-only routes under `customer-bot`, with the existing per-channel secret: own upcoming appointments together
  with the dates and slots open to request, register, request, move, cancel.
- Share the booking and registration services with the LINE app. Move and cancel are new, with the same
  per-customer lock, an edit-time check, and Telegram notices to staff.
- Customers have no field for pickup or drop-off instructions. Instructions given while registering stay in the draft
  and go into the notes of the appointment requested next. No sheet column is added.

**B**
- The `request` object, the two skill files, the draft store, Flex cards, button handling, and LINE location
  messages (dropped today) for the map pin.
- `open_skill` in `ai.mjs`, which has no function calls today.
- Instructions that contradict this change too: `knowledge.md` currently forbids collecting registration details
  in chat or booking for the customer. Every changed line is shown to the owner before release.
- A new switch, off by default, separate from `CUSTOMER_LOGIN_ENABLED`.

## Order

1. W routes and tests.
2. B draft, cards and tests. Card pictures go to the owner before release.
3. One run against the live API with the test customer KLX, including the real lookup and secret, since a mocked
   lookup hid the account-check failure on 2027-01-02.
4. Release with the switch limited to the owner's LINE account, then open it to everyone.

Messenger follows later. It has no Flex cards and its sign-in is still off.

## Owner decisions (2027-01-02)

1. A customer never books directly. Every new or moved appointment is a request saved as `PENDING`, and only staff
   change it to `CONFIRMED`. This covers the LINE app too, which saved `CONFIRMED` before.
2. Customers may move or cancel by themselves until the appointment day. Moving a confirmed appointment makes it
   `PENDING` again. Cancelling takes effect at once.
3. A pickup must be requested at least 1 hour before the slot starts. A return delivery must
   be requested at least 24 hours before the slot starts.
4. Email is required when registering, in chat as in the app.
5. No LINE message when staff confirm or refuse, since pushes use the monthly quota. Customers look in the LINE app,
   so the app must list their requests with the status: waiting for the shop, confirmed, or cancelled. The result card
   in chat says so too.
6. A customer with an order that is not `COMPLETED` (or `CANCELLED`) cannot request a new pickup. They must arrange the
   return delivery of that order first. Enforced by the API, so it holds in the LINE app and in chat.
7. The LINE app never shows an order's due date, which is the shop's internal deadline. It shows the delivery
   appointment of that order, when there is one.
8. Each open order in the list has a delivery button beside the pay button.

Because of 6, a customer may have several open orders, so a delivery request is refused only when that same order
already has an active delivery. On 2027-01-02, 105 customers had an open order and 33 of them had two or more.
