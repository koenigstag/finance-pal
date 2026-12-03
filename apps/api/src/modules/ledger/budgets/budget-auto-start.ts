import { conversionBetween, convertMoney, sumMoney, type Rate } from '@ft/shared-contracts';

/** How many months before the one being started an expense line's amount is averaged over. */
export const AVERAGED_MONTHS = 3;

/**
 * The month `instant` falls in, as the budgets table stores one: the date of its first day. In UTC:
 * a group has no time zone of its own, and its members may each be in another.
 */
export function monthOf(instant: Date): string {
  return `${instant.getUTCFullYear()}-${String(instant.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

/** The month `count` months after `month` (before it, for a negative count). */
export function addMonths(month: string, count: number): string {
  const [year, index] = month.split('-').map(Number);
  return monthOf(new Date(Date.UTC(year, index - 1 + count, 1)));
}

/** The moment `month` begins, in UTC, as monthOf counts it. */
export function startOf(month: string): Date {
  return new Date(`${month}T00:00:00Z`);
}

/**
 * What an expense category's line starts a month at: what was spent on it on average over the
 * AVERAGED_MONTHS months before — the average the app suggests for the line — or what's already
 * set to go out in the month itself where that's more, rounded up to a round figure. With neither,
 * nothing having been spent or planned, the line keeps the amount it had: there's nothing to
 * measure it against, and a limit that money hasn't reached yet is still somebody's intention.
 *
 * `spent` and `planned` are in the line's currency.
 */
export function startingAmount({ amount, spent, planned }: { amount: string; spent: string; planned: string }): string {
  const average = ceilDiv(toCents(spent), BigInt(AVERAGED_MONTHS));
  const scheduled = toCents(planned);
  const wanted = average > scheduled ? average : scheduled;
  if (wanted <= 0n) {
    return amount;
  }
  return fromCents(roundUp(wanted));
}

/**
 * The sum of `amounts` valued in `currency`, at `rates` (as effectiveRates gives them, against any
 * one base). What has no rate is left out, as the app's own totals leave it.
 */
export function sumIn(currency: string, amounts: { amount: string; currency: string }[], rates: Record<string, Rate>): string {
  const converted = amounts.map(({ amount, currency: from }) => {
    if (from === currency) {
      return amount;
    }
    const conversion = conversionBetween(rates, from, currency);
    return conversion ? convertMoney(amount, conversion.rate) : '0';
  });
  return sumMoney(['0.00', ...converted]);
}

// Up to a round figure: a multiple of 100 from 1,000 on, of 10 below that.
function roundUp(cents: bigint): bigint {
  const step = cents >= 100_000n ? 10_000n : 1_000n;
  return ceilDiv(cents, step) * step;
}

function ceilDiv(value: bigint, divisor: bigint): bigint {
  return value <= 0n ? value / divisor : (value + divisor - 1n) / divisor;
}

// A money string in whole cents; anything past the second decimal is dropped (amounts here come
// from numeric(14,2) columns and convertMoney, which already stop at the cent).
function toCents(amount: string): bigint {
  const trimmed = amount.trim();
  const [whole, fraction = ''] = trimmed.replace(/^[-+]/, '').split('.');
  const cents = BigInt(whole || '0') * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
  return trimmed.startsWith('-') ? -cents : cents;
}

function fromCents(cents: bigint): string {
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
}
