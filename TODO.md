# Plans

Ideas agreed on but not started yet, roughly in the order they're meant to happen.

## Privacy mode

A switch that hides every amount, for opening the app on a bus, at work or while showing someone
the screen. Sure has one ("privacy mode") behind an eye icon.

**What it should do**

- An eye button in the header, next to the total of all accounts, turns it on and off in one tap.
- While it's on, every amount reads as `••••`: balances, transactions, the budget, the overview and
  the money flow. Names, categories, dates and the shape of the charts stay, so the app can still be
  used; only the figures go.
- It belongs to the device, like the theme: a phone can keep it on while the laptop doesn't. It
  survives a reload.
- Screen readers get the same mask, so nothing is read out that the screen hides.

**Open questions**

- Where amounts are typed (a transaction, a budget line), show them anyway while typing, or mask the
  field too?
- Push notifications show the amount on the lock screen. Should privacy mode reach them as well,
  which would make it a profile setting rather than a device one?
- Turn it on automatically when the app is opened from the home screen after some idle time?

**Where it goes**

- A flag in a store of its own, saved to `localStorage` the way the theme is.
- Amounts are formatted in a handful of places through `formatMoney` (`apps/web/src/lib/money.ts`,
  about 16 calls in 13 files). Masking there, through a hook that reads the flag, covers almost all of
  them; the charts' axis labels and tooltips need a look of their own.
- Tests: each screen with the flag on shows no digits of an amount.
