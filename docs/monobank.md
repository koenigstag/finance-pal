# Monobank sync

A group member can connect their monobank. Its cards and jars are then read on their own a few
times an hour, and what they find comes into the group's accounts. The person gives a personal
token from [api.monobank.ua](https://api.monobank.ua/), as Sure does. Nothing needs installing on a
phone, and no bank or aggregator agreement is involved.

The sync is **optional**. Without `BANK_TOKEN_KEY` the API answers that it isn't set up, the
group's settings say so, and nothing else changes.

## Setting it up

Generate a key once, and put it in the API's environment:

```sh
openssl rand -base64 32
```

```sh
BANK_TOKEN_KEY=...            # a secret: 32 bytes, base64
MONOBANK_API_URL=https://api.monobank.ua   # the default; only a test points it elsewhere
```

Then apply the migration with `pnpm migrate`. On the VPS, `deploy/vps/update.sh` applies it, and
`deploy/vps/init-env.sh` adds a key to `~/.config/containers/env/finance-api.env` when there isn't
one. It never changes a key that is already there.

**Keep the key.** Tokens are stored encrypted under it. With another key the server can't read
them. Each connection then says it needs a new token, and its owner gives one again. What was
already recorded stays.

### Who may use it

Monobank's personal API is meant for a person reading their own statement. Each member connects
their own monobank with their own token. On a shared or self-hosted server, everyone who connects
is trusting whoever runs the server: with `BANK_TOKEN_KEY` and the database, that person could read
the members' statements.

## Using it

**Group settings → Monobank**:

1. Paste the token and press **Connect**. The cards and jars appear, with their balances.
2. For each one, choose where it syncs:
   - **Don't sync**;
   - **New account**: a regular account named "monobank Black ·1234", or for a jar a savings
     account named after the jar. The last month is brought in with an opening balance, so the
     account's balance is the bank's.
   - **An existing account in the same currency**: only what happens from now on is brought in.
     What came before is taken to be entered already.
3. **Save**. The first reads follow within a few minutes.

Anyone in the group sees the connections and what they bring in. Nobody sees the token. Only the
member who connected it, or a group owner or admin, can change the links, replace the token, ask
for a sync or disconnect it. A viewer can't connect one.

**Disconnect** stops the sync and deletes the token. The transactions it recorded stay.

## How it reads

Monobank answers one statement request a minute for each token. A statement covers at most 31 days
and 500 lines. The API checks every 20 seconds for connections that are due, and makes one request
for each (`monobank-sync.service.ts`):

- **List of cards and jars**: every 5 minutes, or on **Sync now**. It notices a new card, a closed
  one, and balances that moved.
- **Statement**: one window of one account per step, in this order:
  1. an account never read;
  2. one whose balance moved, or that was last read an hour ago or more, or before **Sync now**;
  3. what a page of 500 lines cut short;
  4. history, a month at a time, back to where the account's history starts.

A read forward starts 3 days before where the last one ended, and further back if a hold is still
open. A hold that settles or is cancelled is then seen. A read never starts before the account's
history does, so an account linked today doesn't take in last week.

How far each account has been read is in `monobank_accounts`: `synced_from`, `synced_until`, and
`gap_from`/`gap_to` for a gap. The plan itself, with no I/O, is `sync-plan.ts`.

If monobank refuses the token, the connection shows **Needs a new token** and is left alone until
someone gives one. Any other failure is retried in 5 minutes, and its error is shown.

## How a line is recorded

Each statement line is stored once in `monobank_statement_items`, keyed by monobank's id, beside
the transaction it became. Reading the same line again changes that transaction rather than adding
another. Lines go through the same path as transactions from the external API
(`ExternalTransactionsService`), with `source` set to `monobank`:

- **A planned payment** of the same amount on that account is settled, rather than recorded twice.
- **Category**, in this order:
  1. the group's category rules;
  2. where the same shop was filed last time;
  3. what most of the last purchases with the same MCC were filed as;
  4. a category whose name fits the MCC, e.g. "Продукти" for a supermarket. It matches in English,
     Ukrainian and Russian.
- **A move between two synced cards or jars** is one transfer, not an expense and an income. Both
  sides must hold the same money within 2 minutes of each other. A transfer planned between those
  accounts is settled instead.
- **A hold** is recorded at once. When it settles under a new id, the same transaction takes the
  settled amount. When it disappears from the statement, it is taken back.
- **Push**: only lines from the last day, read going forward. History and catch-up don't send any.

The importer is `statement-importer.ts`.

## Trying it locally

The API reads monobank from `MONOBANK_API_URL`, so a stand-in server answering
`/personal/client-info` and `/personal/statement/{account}/{from}/{to}` can play the bank. The
request limits are the API's own to keep, so the stand-in needn't enforce them.

## Not yet

- **Webhook.** Monobank can post each new line to a URL as it happens. That would replace most of
  the polling, but the server has to be reachable from the internet, and each token can have only
  one webhook.
- **Corporate API.** A bank agreement would let people connect without copying a token.
