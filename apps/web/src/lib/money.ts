import {
  convertMoney,
  isPercentageInRange,
  parseMoneyInput,
  percentageSchema,
  percentOf,
  roundBalanceAmount,
  sumMoney,
} from '@ft/shared-contracts';

// Shared with the API: its external endpoints read amounts other apps send the same way, and it
// works percentages and roundings out to the same cent the app does.
export { convertMoney, parseMoneyInput, percentOf, roundBalanceAmount, sumMoney };

/**
 * Turns a typed percentage into the API's form ("3,5" → "3.5"), or null unless it's above zero, at
 * most 100 and has no more than four decimals.
 */
export function parsePercentageInput(input: string): string | null {
  const normalized = input
    .replace(/\s/g, '')
    .replace(/%$/, '')
    .replace(',', '.')
    .replace(/\.$/, '')
    .replace(/^0+(?=\d)/, '');
  return percentageSchema.safeParse(normalized).success && isPercentageInRange(normalized) ? normalized : null;
}

/** The sign of a money string, read from its text (no float parsing): "-0.00" and "0" are zero. */
export function moneySign(amount: string): -1 | 0 | 1 {
  if (!/[1-9]/.test(amount)) {
    return 0;
  }
  return amount.trim().startsWith('-') ? -1 : 1;
}

/** An amount the API will accept for a transaction: well-formed and above zero. */
export function isValidAmountInput(input: string): boolean {
  const amount = parseMoneyInput(input);
  return amount !== null && /[1-9]/.test(amount);
}

/**
 * Display-only formatting. The Number() conversion never feeds back into stored or summed
 * values, so float rounding can't accumulate — it's one conversion per rendered figure.
 *
 * `currencyDisplay: 'narrowSymbol'` prefers the bare sign where Intl has one (₴ rather than "UAH"
 * in English), for tight spots; currencies without one keep their code.
 */
export function formatMoney(
  amount: string,
  currencyCode: string | undefined,
  locale: string,
  { currencyDisplay = 'symbol' }: { currencyDisplay?: 'symbol' | 'narrowSymbol' } = {},
): string {
  const value = Number(amount);
  if (!currencyCode) {
    return new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  }
  return new Intl.NumberFormat(locale, { style: 'currency', currency: currencyCode, currencyDisplay }).format(value);
}

// What an amount reads as in privacy mode. Always the same length, so it can't hint at the size.
export const MONEY_MASK = '••••';

/**
 * An amount as privacy mode shows it: the figure masked, with the sign and the currency where the
 * locale puts them — "₴••••" in English, "•••• ₴" in Ukrainian, "−•••• ₴" for money going out.
 * `signDisplay: 'never'` leaves the sign out as well, for a balance: "•••• ₴" whether it's money
 * held or owed.
 */
export function maskMoney(
  amount: string,
  currencyCode: string | undefined,
  locale: string,
  {
    currencyDisplay = 'symbol',
    signDisplay = 'auto',
  }: { currencyDisplay?: 'symbol' | 'narrowSymbol'; signDisplay?: 'auto' | 'never' } = {},
): string {
  const format = currencyCode
    ? new Intl.NumberFormat(locale, { style: 'currency', currency: currencyCode, currencyDisplay, signDisplay })
    : new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay });
  let masked = '';
  let figure = false;
  for (const part of format.formatToParts(Number(amount))) {
    if (part.type === 'integer' || part.type === 'group' || part.type === 'decimal' || part.type === 'fraction') {
      if (!figure) {
        masked += MONEY_MASK;
        figure = true;
      }
    } else {
      masked += part.value;
    }
  }
  return masked;
}

/** Display-only, like formatMoney: "3.5" as 3.5% in English, 3,5 % in Russian. */
export function formatPercentage(percentage: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 4 }).format(Number(percentage) / 100);
}
