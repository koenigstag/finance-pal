# External API

Other apps can read and change a group's transactions, accounts and categories through
`/api/external/v1`, authenticated with an API key. It was made for phone automations that turn
bank notifications into transactions, and works for any script or tool that can send an HTTP
request.

It is separate from the routes the web app uses and versioned on its own: a change that would
break a client comes as `/api/external/v2`, never as a change to v1. The contract is
[`libs/shared/contracts/src/lib/external/external.contract.ts`](../libs/shared/contracts/src/lib/external/external.contract.ts).

## API keys

Create one in the app: open a group's settings, then **API keys**, then **New key**. The key is
shown once, with the address to send requests to and an example request. Only a hash of it is
stored, so a lost key can't be recovered: delete it and make another.

A key belongs to the person who made it and works in **one group**, acting as that person:

- It never does more than they may. A viewer's key only reads, and in an archived group every
  key only reads.
- It stops working when they leave the group or are removed from it, and when it expires, if an
  expiry was chosen.
- Deleting it takes effect at once. Changing what it may do keeps the key, so the app holding
  it needn't be touched.
- Nobody else in the group sees it, the owner included.

What a key may do is set per resource:

| Scope                  | Allows                                                                       |
| ---------------------- | ---------------------------------------------------------------------------- |
| `transactions:read`    | listing and reading transactions                                             |
| `transactions:create`  | recording transactions                                                       |
| `transactions:update`  | changing transactions                                                        |
| `transactions:delete`  | deleting transactions, on the MCP endpoint                                   |
| `filing:update`        | filing any transaction, past ones too, under a category, on the MCP endpoint |
| `accounts:read`        | listing and reading accounts, with balances                                  |
| `accounts:create`      | creating accounts                                                            |
| `accounts:update`      | changing accounts                                                            |
| `accounts:delete`      | deleting accounts, on the MCP endpoint                                       |
| `categories:read`      | listing and reading categories                                               |
| `categories:create`    | creating categories and subcategories                                        |
| `categories:update`    | renaming and moving categories                                               |
| `categories:delete`    | deleting categories, on the MCP endpoint                                     |
| `categoryRules:read`   | listing category rules, on the MCP endpoint                                  |
| `categoryRules:create` | adding category rules, on the MCP endpoint                                   |
| `categoryRules:update` | changing category rules, on the MCP endpoint                                 |
| `categoryRules:delete` | deleting category rules, on the MCP endpoint                                 |
| `budgets:read`         | reading a month's budget, on the MCP endpoint                                |
| `budgets:create`       | adding budget lines, on the MCP endpoint                                     |
| `budgets:update`       | changing budget lines, on the MCP endpoint                                   |
| `budgets:delete`       | removing budget lines, on the MCP endpoint                                   |

Nothing is ever deleted through this API's routes, and budgets, filing and category rules have
none: those scopes open the [MCP endpoint](mcp.md)'s tools, where AI assistants work with a group
through the same keys, or with one they get by signing in.

Recording transactions from notifications needs `transactions:create` only, including when a
notification is recorded onto a payment already in the app (see below). Accounts and categories
can be named without reading them.

## Requests

Send the key in a header, either one; `X-Api-Key` wins if a request has both:

```http
Authorization: Bearer fpk_…
X-Api-Key: fpk_…
```

Never put it in the URL: addresses end up in server and proxy logs. Access tokens from the web
app don't work here, and keys don't work anywhere else.

Bodies are JSON (`Content-Type: application/json`). Recording and changing transactions also
accepts `application/x-www-form-urlencoded`, since every field of those is text.

Errors come back as `{ "statusCode": 400, "message": "…" }`. A body that doesn't fit the schema
also lists every problem, each with the field's `path`, under `bodyResult.issues`; `message` is
the first of them, like `amount: Expected an amount like "125.50"…`.

| Status | Means                                                                          |
| ------ | ------------------------------------------------------------------------------ |
| 400    | the request is wrong: the message says what                                    |
| 401    | no key, or one that doesn't exist, was deleted or has expired                  |
| 403    | the key lacks the route's scope, or its owner's role doesn't allow the change  |
| 404    | nothing with that id or name in the key's group                                |

`GET /key` answers any valid key with its scopes and its group, which makes it a good first
request when setting up a client:

```sh
curl https://<api host>/api/external/v1/key -H "Authorization: Bearer fpk_…"
```

### Names instead of ids

Wherever a body refers to an account or a category it may give the id (`accountId`) or the name
(`accountName`), not both. Names are compared without regard to case, surrounding spaces or how
an accented letter is encoded. When an active and an archived one share a name, the active one
is meant. A name several active ones share is refused, asking for the id.

Ids are what the list endpoints return. They don't change when something is renamed; names do.

### Amounts, dates and currencies

- Amounts are text like `"125.50"` or `"1 250,50"`: digits, optionally grouped by spaces, and up
  to two decimals after a point or a comma. A JSON number such as `125.5` works too. Anything
  that would take a guess is refused: `"1.234"` could be a thousand or three decimals, and
  `"1,234.50"` mixes separators. Amounts are never negative; the type says which way money went.
- Dates are ISO 8601 with a UTC offset: `2026-09-18T14:05:00+03:00` or `2026-09-18T11:05:00Z`.
  Left out when recording a transaction, the date is the moment the request arrives.
- Currencies are ISO 4217 codes (`UAH`). A transaction is always in its account's currency.

## Endpoints

All paths start with `/api/external/v1`.

| Method  | Path                              | Scope                  |
| ------- | --------------------------------- | ---------------------- |
| `GET`   | `/key`                            | any key                |
| `GET`   | `/transactions`                   | `transactions:read`    |
| `GET`   | `/transactions/:transactionId`    | `transactions:read`    |
| `POST`  | `/transactions`                   | `transactions:create`  |
| `PATCH` | `/transactions/:transactionId`    | `transactions:update`  |
| `GET`   | `/accounts`                       | `accounts:read`        |
| `GET`   | `/accounts/:accountId`            | `accounts:read`        |
| `POST`  | `/accounts`                       | `accounts:create`      |
| `PATCH` | `/accounts/:accountId`            | `accounts:update`      |
| `GET`   | `/categories`                     | `categories:read`      |
| `GET`   | `/categories/:categoryId`         | `categories:read`      |
| `POST`  | `/categories`                     | `categories:create`    |
| `PATCH` | `/categories/:categoryId`         | `categories:update`    |
| `POST`  | `/notifications`                  | `transactions:create`  |

## Recording a transaction

`POST /transactions`:

| Field                                  | For                   | Notes                                                                    |
| -------------------------------------- | --------------------- | ------------------------------------------------------------------------ |
| `type`                                 | all                   | `expense`, `income` or `transfer`                                        |
| `amount`                               | all                   | see above                                                                |
| `accountId` / `accountName`            | all                   | left out: the group's favourite account                                  |
| `date`                                 | all                   | left out: now                                                            |
| `note`                                 | all                   | up to 1000 characters                                                    |
| `categoryId` / `categoryName`          | expenses and income   | optional; a category of the transaction's type                           |
| `subcategoryId` / `subcategoryName`    | expenses and income   | optional; a subcategory of that category                                 |
| `toAccountId` / `toAccountName`        | transfers             | required                                                                 |
| `destAmount`                           | transfers             | what arrived; required exactly when the two accounts' currencies differ  |
| `idempotencyKey`                       | all                   | optional; see [Sending a request more than once](#sending-a-request-more-than-once) |

A subcategory may also be named as the category (`"categoryName": "Taxi"`), and a subcategory
named alone brings its category along, as long as no other category has one called the same.

A transaction recorded through a key keeps the key's name as its `source`, and the app shows it
on the transaction: "Added via iPhone shortcut".

```sh
# An expense, by names
curl -X POST https://<api host>/api/external/v1/transactions \
  -H "Authorization: Bearer fpk_…" -H "Content-Type: application/json" \
  -d '{"type":"expense","amount":"1 250,50","accountName":"Monobank","categoryName":"Groceries","note":"Silpo"}'

# A transfer that converts
curl -X POST https://<api host>/api/external/v1/transactions \
  -H "Authorization: Bearer fpk_…" -H "Content-Type: application/json" \
  -d '{"type":"transfer","amount":"4150","accountName":"Monobank","toAccountName":"Wise EUR","destAmount":"90.20"}'
```

The response is the transaction, with `201 Created`.

### Sending a request more than once

A bank may post the same notification twice, and a client may send a request again when it never
got the answer. Give such a request an idempotency key and a repeat records nothing: it gets the
transaction the first request recorded, with `201` and a header `Idempotent-Replayed: true`.

```http
Idempotency-Key: 5d1c4f3e-8a9b-4d2e-9f61-0c7e2b3a4d5f
```

- The key is any text up to 1000 characters that stays the same for a repeat and changes for a
  new transaction: a UUID the client keeps with the request, or a notification's own text, which
  usually carries the balance after the payment. Only a digest of it is stored.
- It goes in the `Idempotency-Key` header or in the body as `idempotencyKey`, and a request with
  both must use one key. Use the body for text a header can't carry: HTTP clients on Android
  refuse a header with Cyrillic in it, and no header holds a line break.
- Keys belong to the group and don't expire. A transaction deleted in the app keeps its key, so a
  repeat can't bring it back; it's answered like the first request.
- A repeat may differ in its date, note and category, and still gets the first transaction. The
  same key with a different amount, account or type is refused with `422`: the key isn't telling
  transactions apart, and quietly dropping the second one would lose money from the records.
- A request that failed keeps nothing: correct it and send it again with the same key.
- Copies arriving at the same moment still record one transaction.

`PATCH /transactions/:transactionId` takes the same fields except `type`, which never changes.
What a request leaves out stays as it was. A new category drops a subcategory the request
doesn't name again, `null` clears a category or a subcategory, and an empty `note` clears the
note.

`GET /transactions` lists them newest first, 50 at a time (`limit` up to 200); of two dated the
same moment, the one recorded later comes first. Pass the response's `nextCursor` as `cursor` for
the next page. It filters by `accountId`, `categoryId` (a category takes in its subcategories'
transactions), `type`, `dateFrom`, `dateTo`, `search`, which looks in notes, and the amount:
`amountMin` (at least), `amountAbove` (more than), `amountMax` (at most) and `amountBelow` (less
than), each written as an `amount` is. The same value in `amountMin` and `amountMax` finds that one
amount. The amount received in another currency counts as well, as long as it is within every bound
given.

## Forwarding a bank's notification

`POST /notifications` records what a bank's notification says. The phone forwards the notification
as it is, and the API reads it the way that bank words them: which way the money went, how much,
in what currency, and who it went to or came from, which becomes the note. It is recorded as
`POST /transactions` records, idempotency included: the text is the key, so a notification the
bank posts twice records once.

The body names the bank and gives the text:

```json
{"type":"abank","text":"🛒 -133.40 ₴\nАТБ\nКешбек: 1.6 ₴\nБаланс: 5 757.11 ₴"}
```

Or send the bare text as `text/plain`, with the bank in the query string:
`POST /notifications?type=abank`. That form needs no escaping, which matters to automation apps
that can't escape a notification's quotes and line breaks into JSON.

- The text should hold the notification's title and its text, one after the other on separate
  lines. Some banks print the amount in the title. An expanded text repeating the same lines is
  fine.
- The account is the one set to receive that bank's notifications. In the app, edit the account
  and choose the bank under **Bank notifications**. A bank with accounts in several currencies
  has one receiving each, and the currency in the notification picks it. Two in one currency, a
  debit card and a credit card, are told apart by the card: set **Card's last digits** on each
  (`0928`), and the card the notification names picks it. Banks print two of its last digits
  (`5*28`) or four (`*0928`); either matches. An account set to no card takes the cards no other
  account is set to, and a card no account takes gets a 422.
- The category comes from the group's category rules, set in the app under the group's settings,
  **Category rules**. A rule pairs a piece of text with a category. The rule whose text is in the
  shop's name decides, ignoring case, and the longest such text wins when several are. With no
  rule that fits, the transaction has no category.
- A payment already in the app isn't recorded a second time. When exactly one transaction on the
  account fits it, the notification is recorded onto that one instead:
  - **planned**: a series' payment or one planned ahead, due up to 3 days later, or for a series up
    to 7 days earlier (a bill paid late), for an amount within 10% of the planned one;
  - **entered by hand**: up to a day before, for exactly the amount.

  It has to be the same type, expense or income, not filed under a different category from the
  one the rules give the payment, and not itself recorded from a notification. When several fit,
  the one for exactly the amount is taken if only one is; otherwise the payment is recorded on
  its own, as it would be with nothing to match. The transaction takes the amount the bank
  charged; a planned one is dated now, as **Add now** does in the app, and a series moves on to
  its next payment. What someone filed it under or wrote in its note stays, and a category or a
  note it lacks comes from the notification. The response is that transaction, and the
  notification sent again finds it, as any repeat does.

| Status | Means                                                                                         |
| ------ | --------------------------------------------------------------------------------------------- |
| 201    | recorded; the transaction, as `POST /transactions` answers. Sent again: the same one, with `Idempotent-Replayed: true` |
| 200    | `{"recorded": false, "reason": "…"}`: nothing to record, such as a declined payment |
| 422    | the text isn't worded like anything the API knows from that bank, no account receives the bank's notifications, or none of them is in the notification's currency or takes its card |

A text the API can't read is logged on the server, whole, so its wording can be taught to the
parser. Texts it reads are never logged.

Banks, by `type`:

- **`abank`, A-Bank** (the àbank24 app). It reads the title's signed amount and currency
  (`🛒 -133.40 ₴`), the name at the start of the text, and the balance line (`Баланс: …`), which
  every payment has. A notification without one gets a 422 rather than a guess.
  - A move between your own A-Bank cards records nothing. It posts a minus on one card and a
    plus on the other, and the two cancel out.
  - A declined payment records nothing.
  - A fee (`Комісія: 20.00 ₴`) isn't in the title's amount, so it's added to the expense:
    `-500.00 ₴` with that fee records 520.00. A fee it can't read, or one in another currency
    than the payment, gets a 422.
  - A purchase abroad arrives in its own currency (`-4 280.00 HUF`), so it's refused unless an
    account in that currency receives A-Bank's notifications.
- **`privatbank`, PrivatBank** (the Privat24 app). A notification is one line: the signed amount,
  Privat24's category and the shop or person, the card, the time, then the figures after it. The
  parser was written from the ones its customers received, the newest without a date (a year is
  never printed):

  ```
  -116₴ Таксі. Uklon 5*11 14:44 Бал. 1 337.10₴
  -6€(303.03₴) BIP BIP BUSINESS S.L., ALMARDA 4*22 18:12 Кешбек 9.09₴ Бал. 8 201.64₴ Кред. ліміт 15 000₴
  +600₴ Зарахування переказу. Іваненко О. 4*22 09:20 Бал. 1 713.25₴
  ```

  The sign says which way the money went. The note is the category and the shop together
  (`Таксі. Uklon`), so a category rule can go by either. The card (`5*11`: its first digit and
  last two) picks the account when two of PrivatBank's are in one currency.
  - A payment in another currency comes with what the card paid, in brackets, and records that:
    `-6€(303.03₴)` is 303.03 UAH. One without it gets a 422.
  - A fee (`Комісія 1₴`) is added to money going out and taken from money coming in, which is
    what the balance shows.
  - The rounding up into the Скарбничка (`Na Skarbnychku 6.29UAH`) is left out: it's your own
    money moved between two accounts, which a notification can't record. The card's balance in
    the app is off by it until you record the transfer.
  - It has to have the balance after it (`Бал.`): two taxis in the same minute would otherwise
    read as one notification sent twice.
  - The older notifications (2019 to 2021, at least) had no sign; one is read when its words say which way the
    money went (`Зарахування`, `Відправник:`, `Зняття готівки`, `Одержувач:`…), and one naming
    only the shop gets a 422.
  - A move between your own PrivatBank cards records an expense on one and an income on the
    other. A request to confirm a payment (`… запитує оплату`), a one-time code and a declined
    payment (`ВІДМОВА`) record nothing.
- **`raiffeisen`, Raiffeisen Bank** (the MyRaif app; its SMS and Viber messages say the same). A
  notification is a sentence or a few, in Ukrainian, transliterated Ukrainian, Russian or English,
  and the bank has reworded them over the years. The parser was written from the ones it sent
  from 2020 to 2026, and reads what they have in common rather than each wording:

  ```
  9.99 EUR (kurs 44.7688) UAH 30.11.24 05:18 Visa Signature *1111 splata za tovar/poslugu. NETFLIX INTERNATIONAL B.V. Orientovnyi zalyshok:2709.76UAH.
  120.00 UAH 01.10.25 13:38 Mastercard 100 days *4444 perekaz na vashu kartku Visa Signature *5555. Zalyshok: 2742.42 UAH
  14.02.26 Зарахування коштів 4500.00 UAH на 2620000000001. Баланс: 4644.59 UAH
  ```

  The amount is the first one with a currency. Which way it went comes from the words for the
  operation: a payment, a withdrawal, money sent or written off; money credited, a top-up, a
  refund, a transfer to your card, a salary. The note is the shop, the text between the
  operation's own details and the balance (`Залишок`, `Zalyshok`, `Доступна сума`,
  `Orientovnyi zalyshok`, `Available amount`…); a salary's is its words, and a credit that names
  nobody has none.
  - A payment in another currency comes with the bank's rate into the card's, and records what
    left the card: `9.99 EUR (kurs 44.7688) UAH` is 447.24 UAH. It's as approximate as the
    bank's balance in the same notification: the card is charged days later, at that day's rate.
    Without a rate, as for a refund abroad or currency bought, it gets a 422.
  - It has to tell two payments apart, since its text is the idempotency key: by the balance
    after it, or by the date and the card or account. A credit with neither
    (`Na rakhunok UA… zarakhovano 152.00 UAH`) gets a 422 rather than have a second one like it
    taken for a repeat and lost.
  - Words for both ways, or for neither, get a 422. A top-up of a phone or a deposit is money
    leaving the card, whatever "поповнення" alone would say.
  - A move between your own Raiffeisen cards records an expense on one and an income on the
    other. With both cards on one account in the app, the two are left to delete by hand.
  - A one-time code and a declined payment record nothing.

## Accounts and categories

`POST /accounts` takes `name` and `currency`, and optionally `type` (`regular`, `debt`,
`savings`), `description`, `isIncludedInBalance` and `isFavourite`. `PATCH` changes the same
fields except the currency, which stays: the account's transactions were recorded in it.
Accounts come back with `balance`, which leaves out transactions dated in the future, and
`plannedBalance`, which counts them.

`POST /categories` takes `name` and `type` (`expense` or `income`), and `parentId` or
`parentName` to make it a subcategory of a top-level category of the same type. `PATCH` renames
it or moves it; `"parentId": null` makes a subcategory top-level. `GET /categories` lists
categories and subcategories together, optionally only one `type`; `parentId` links a
subcategory to its category.

## A phone automation: MacroDroid

Other automation apps (Tasker, Automate, iOS Shortcuts) work the same way: a trigger, and one
HTTP request.

### Forwarding the notification, for a bank the API reads

The phone only forwards the notification; everything else happens on the server.

1. In the app, create a key with **Transactions: Add**. Set **Bank notifications** on the account
   the bank's payments go to. With two of the bank's accounts in one currency (PrivatBank's debit
   card and credit card), set **Card's last digits** on each as well.
2. In MacroDroid, create a macro with the **Notification Received** trigger, set to the bank's app
   (for A-Bank, àbank24; for PrivatBank, Privat24; for Raiffeisen Bank, MyRaif). Under the text
   content choose **Matches**
   and tick **Use regex**. The pattern below passes only payments, meaning an amount with decimals
   and a currency, and never a code, so one-time codes stay on the phone:

   ```
   (?s)^(?!.*(Код|код|OTP|пароль|Пароль|parol|Parol|Passcode|passcode|PIN)).*\d(\d| |\u00A0|\u202F)*(\.|,)\d\d?( |\u00A0|\u202F)?(₴|грн|UAH|USD|EUR|PLN|GBP|CHF|CZK|HUF|TRY|GEL|MDL|RON|BGN|SEK|NOK|DKK|CAD|JPY|CNY|AED|ILS|KZT).*$
   ```

   PrivatBank prints whole amounts without decimals (`-116₴`), so for Privat24 use this one: each
   of its payments has the balance after it (`Бал.`), and only those can be recorded.

   ```
   (?s)^(?!.*(Код|код|OTP|пароль|Пароль|parol|Parol|Passcode|passcode|PIN)).*(Бал|Bal)(\.|:).*$
   ```

   With a regex, MacroDroid matches the whole text and ignores **Ignore case**, which is why the
   pattern starts and ends with `.*` and spells out both cases. It has no `{…}` quantifiers,
   because MacroDroid reads braces as magic text.
3. Add an **HTTP Request** action:
   - method `POST`, address `https://<api host>/api/external/v1/notifications?type=abank`, or
     `?type=privatbank` for PrivatBank, `?type=raiffeisen` for Raiffeisen Bank
   - a header `X-Api-Key` with the key
   - a body of type `text/plain`, holding the title, the text and the expanded text:

     ```
     {not_title}
     {notification}
     {not_text_big}
     ```

   `{notification}` alone isn't enough: A-Bank prints the amount in the title.
4. Optionally, save the response code into a variable. `201` is recorded, `200` is nothing to
   record, and `422` says in its body what went wrong.

   For a bank whose notifications the parser knows only from others' (PrivatBank and Raiffeisen
   Bank so far), don't leave this out: save the code into `code` and the body into `answer`, and
   add an **If** on `code` = 422 with a **Display Notification** of `{lv=answer}` and the
   notification's own text. A wording the parser hasn't met is then noticed the first time, and
   its text, which the server logs whole (`Unread privatbank notification` or `Unread raiffeisen
   notification` in the API's log), is what it takes to teach the parser.

### Parsing on the phone, for any other bank

What follows turns a bank's notification into an expense by taking the amount out on the phone
and sending `POST /transactions`.

1. In the app, create a key with **Transactions: Add** and copy it, along with the address shown
   next to it.
2. In MacroDroid, create a macro with the **Notification Received** trigger, set to your bank's
   app. Narrow it with the text that only payment notifications carry (for example "Покупка" or
   "Payment"), so balance reminders and codes don't turn into expenses.
3. Take the amount out of the notification's text, `[notification]`, into a local variable
   `amount`, with a Text Manipulation action and a regular expression. For text like
   "Покупка 1 250,50 UAH" the expression `(\d[\d \u00A0\u202F]*[.,]\d{2})` finds `1 250,50`,
   which the API accepts as it is. The two escapes are the no-break spaces many apps group digits
   with. Not every regular expression engine counts them as `\s`, and a pattern that stops at
   one reads `1 250,50` as `250,50`. Try the expression on a few real notifications. Take the
   shop's name out the same way if you want it as the note.
4. Put the notification's text into a variable `key` too, with its line breaks and double quotes
   replaced by spaces (Text Manipulation again): either one would make the body below invalid
   JSON. The text is the idempotency key, so a notification posted twice records one expense.
5. Add an **HTTP Request** action:
   - method `POST`, address `https://<api host>/api/external/v1/transactions`
   - a header `Authorization` with the value `Bearer fpk_…`
   - a body of type `application/json`:

     ```json
     {"type":"expense","amount":"{lv=amount}","accountName":"Monobank","note":"{lv=shop}","idempotencyKey":"{lv=key}"}
     ```

   Keep the amount in quotes: `1 250,50` isn't a JSON number. The key goes in the body rather
   than a header because the text is in Cyrillic, which Android won't send in a header.
6. Optionally, save the response code into a variable and show a notification when it isn't
   `201`, so a refused request doesn't go unnoticed. A `422` means two notifications with the same
   text asked for different amounts, which the key can't tell apart.
