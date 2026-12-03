# Plans

Ideas agreed on but not started yet, roughly in the order they're meant to happen.

## Ideas

Suggested but not agreed on yet, so each needs a yes before work starts. The first one is the
one recommended next.

### Reminders before a series' payment

A push the day before a repeating payment comes round: "Tomorrow: Rent, ₴12,000". Today a
notification only arrives once a planned transaction has already been recorded, and nothing warns
ahead of it.

**What it should do**

- By default, at 9:00 in the person's own time zone, the day before the payment.
- A switch of its own on the notifications page, "Upcoming payments", per device like the other
  topics.
- Everyone in the group gets it, viewers excepted, each in their own language.
- With "Hide amounts" on, it leaves the amount out, as the other notifications do.
- Sent once per payment, even if the server restarts around 9:00.

**Later, if wanted**

- How early, per series: on the day, 1 day or 3 days before.

**Where it goes**

- Push, per-device topics and the scheduler are all there already.
- A small migration to remember which payments have been reminded of, so a restart doesn't send
  one twice.

### Currency names in the app's language

Currency pickers read "UAH — Ukrainian Hryvnia" in every language, Ukrainian and Russian
included: the names come from the `currencies` table, in English.

**Where it goes**

- `Intl.DisplayNames(language, { type: 'currency' })` names each code in the UI's language, and
  falls back to the table's name for a code it doesn't know.
- The places that show a name:
  - `features/accounts/account-dialog.tsx`;
  - `features/categories/category-dialog.tsx`;
  - `features/profile/profile-form.tsx`;
  - `features/profile/exchange-rates-card.tsx`.
- Searching the picker should match the translated name as well as the English one and the code.

### Rate limits on the public endpoints

The API has no rate limiting anywhere yet. The endpoints that need no sign-in are the ones that
want it first:

- login and registration, against password guessing;
- the invite preview (`GET /invites/:token`). Its tokens are 256-bit random, so guessing one isn't
  practical, but nothing slows down someone trying;
- the OAuth endpoints an AI assistant signs in through.

**Where it goes**

- `@nestjs/throttler`, with limits per IP on those routes only, answering 429.
- Behind the server's reverse proxy, the client's IP comes from `X-Forwarded-For`, so Express
  needs `trust proxy` set to match.
