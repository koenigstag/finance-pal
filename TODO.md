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

## Ideas from Sure

From comparing Finance Pal with Sure's source as of 2026-12-03, most useful first. Like the ideas
above, each needs a yes before work starts. The first three are the ones recommended.

### Monobank sync

Sure connects monobank cards and jars through the person's own token from api.monobank.ua.

- Today transactions come in from the bank's notifications. The API gives the exact amount, the MCC
  code (which can pick the category) and the balance.
- It also offers a webhook for each new transaction, so nothing waits for a poll.
- Limits: one request per 60 seconds per function, and one statement covers at most 31 days.

**Where it goes**

- The token has to be usable, not just checked, so it's stored encrypted rather than hashed.
- A link between a monobank account and a Finance Pal account.
- MCC codes map to categories; category rules still win where one matches.
- What comes in goes through the same matching as bank notifications, so a planned payment is
  settled rather than recorded twice.

### Password reset by email

Today a forgotten password means losing access to one's groups. Sure has password resets and email
confirmation, and later added passkeys and two-factor sign-in.

- The API sends no email yet, so this starts with sending it (SMTP settings in the environment).
- The reset link is one-time and short-lived, its token stored as a hash like invite links.
- Resetting signs every other device out, as changing the password does now.

### Subscriptions and repeating payments found in the history

Sure looks for repeats in the history and suggests a series. The person confirms or dismisses it,
and a dismissed one is never suggested again. It also watches the price: a change of 10% or more
gets a notice.

- "Netflix, monthly, about ₴299. Make it a series?"
- A push: "Spotify went up from ₴169 to ₴199."

### Insights

Sure works out observations every night: unusual spending, a budget at risk, not enough on an
account for the next bill, bank fees, the share of fixed commitments. Three show on the dashboard,
and the same go out as push notifications.

- Start with two or three: a budget at risk, a series' payment the account won't cover, spending in
  a category well above usual.
- Cards in the overview, and a push topic of their own.

### Goals with a date

Savings accounts have a goal amount already. Sure's goals also have a date, can span several
accounts, and match what was put aside with the transfer that did it.

- With a date, the app can say "put aside ₴N a month", and notify when the goal is reached.

### Splitting a transaction

One receipt over several categories, e.g. groceries and household goods. The budget and the
overview then count each part where it belongs.

### Calendar feed of upcoming payments

Sure's iCal feed is subscribed to in Google or Apple Calendar through a secret link. It carries only
payments, 90 days ahead, and no balances. Resetting the secret revokes every link shared so far.

- Upcoming payments are worked out already (`recurring-rules/upcoming`), so this one is small.

### Transfers and duplicates

Sure suggests joining an expense from one account and an income to another into one transfer, and
finds duplicates.

- Useful when a bank notification records a transaction that was already entered by hand.

### Balances and net worth over time

A chart of how balances changed, and small sparklines by the accounts. The overview shows income and
spending, not how balances moved.

### Importing CSV and XLSX statements

With the columns mapped by hand. Sure reads CSV, YNAB, Mint, Monarch, QIF and even PDF statements.
Finance Pal imports only a 1Money backup.

### Receipt photos

Files attached to a transaction. Needs file storage on the server.

### Personal accounts inside a shared group

Sure sets access to each account per member. A common ask for couples: a shared budget, but one's
own card out of view.

- Row-level security on accounts and their transactions would have to take it into account.

### Not worth taking from Sure

- Its dozens of bank and broker integrations, and investments with holdings and trades.
- The in-app AI chat: an AI assistant already connects from outside through MCP.
