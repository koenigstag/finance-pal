// Monobank names currencies by their ISO 4217 number (980), the app by their letters (UAH).
const ALPHA_BY_NUMERIC: ReadonlyMap<number, string> = new Map([
  [980, 'UAH'],
  [840, 'USD'],
  [978, 'EUR'],
  [985, 'PLN'],
  [826, 'GBP'],
  [756, 'CHF'],
  [203, 'CZK'],
  [348, 'HUF'],
  [946, 'RON'],
  [975, 'BGN'],
  [752, 'SEK'],
  [578, 'NOK'],
  [208, 'DKK'],
  [392, 'JPY'],
  [156, 'CNY'],
  [124, 'CAD'],
  [36, 'AUD'],
  [554, 'NZD'],
  [949, 'TRY'],
  [376, 'ILS'],
  [933, 'BYN'],
  [498, 'MDL'],
  [981, 'GEL'],
  [51, 'AMD'],
  [398, 'KZT'],
  [944, 'AZN'],
  [784, 'AED'],
  [702, 'SGD'],
  [344, 'HKD'],
  [410, 'KRW'],
  [356, 'INR'],
  [764, 'THB'],
  [986, 'BRL'],
  [484, 'MXN'],
  [710, 'ZAR'],
  [818, 'EGP'],
]);

// Currencies without cents: their minor unit is the unit itself.
const NO_MINOR_UNITS = new Set([392, 410]);

/** "UAH" for 980; null for a number not known here. */
export function currencyAlpha(numeric: number): string | null {
  return ALPHA_BY_NUMERIC.get(numeric) ?? null;
}

/** A sum in minor units as the app writes amounts: 12345 → "123.45", without the sign. */
export function fromMinorUnits(minor: number, numeric: number): string {
  const absolute = Math.abs(minor);
  if (NO_MINOR_UNITS.has(numeric)) {
    return `${absolute}.00`;
  }
  return `${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}
