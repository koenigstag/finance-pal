import type { MonobankStatementItem } from '@ft/api-database';
import { noteOf, openingBalanceNote, sameMoney, settledFrom } from './statement-importer';

const UAH = 980;
const USD = 840;

const stored = (overrides: Partial<MonobankStatementItem>): MonobankStatementItem => ({
  monobankAccountId: 'a',
  itemId: 'h',
  groupId: 'g',
  transactionId: 't',
  time: new Date('2026-12-01T10:00:00Z'),
  amount: -50000,
  operationAmount: -1200,
  currencyCode: USD,
  balance: 0,
  hold: true,
  mcc: 5812,
  description: 'Cafe',
  ...overrides,
});

describe('sameMoney', () => {
  it('matches the same sum both ways between accounts in one currency', () => {
    expect(sameMoney({ currencyCode: UAH }, { amount: -1000, operationAmount: -1000, currencyCode: UAH }, { currencyCode: UAH }, { amount: 1000, operationAmount: 1000, currencyCode: UAH })).toBe(true);
    expect(sameMoney({ currencyCode: UAH }, { amount: -1000, operationAmount: -1000, currencyCode: UAH }, { currencyCode: UAH }, { amount: 999, operationAmount: 999, currencyCode: UAH })).toBe(false);
  });

  it('matches between currencies by what one side paid in the other side currency', () => {
    // 100 USD bought with the hryvnia card: it says 4,150 UAH, paid as 100 USD.
    const uahSide = { amount: -415000, operationAmount: -10000, currencyCode: USD };
    const usdSide = { amount: 10000, operationAmount: 10000, currencyCode: USD };
    expect(sameMoney({ currencyCode: UAH }, uahSide, { currencyCode: USD }, usdSide)).toBe(true);
    expect(sameMoney({ currencyCode: USD }, usdSide, { currencyCode: UAH }, uahSide)).toBe(true);
    expect(sameMoney({ currencyCode: UAH }, uahSide, { currencyCode: USD }, { ...usdSide, amount: 9900 })).toBe(false);
  });
});

describe('settledFrom', () => {
  const line = { time: Date.parse('2026-12-03T08:00:00Z') / 1000, amount: -50500, operationAmount: -1200, currencyCode: USD };

  it('finds the hold a payment settled from, though the rate moved the hryvnia amount', () => {
    const hold = stored({});
    expect(settledFrom([hold], line)).toBe(hold);
  });

  it('wants the same sum in the currency paid, the same way, and not long before', () => {
    expect(settledFrom([stored({ operationAmount: -1300 })], line)).toBeNull();
    expect(settledFrom([stored({ amount: 50000 })], line)).toBeNull();
    expect(settledFrom([stored({ time: new Date('2026-11-01T10:00:00Z') })], line)).toBeNull();
  });

  it('takes the nearest of several', () => {
    const older = stored({ itemId: 'old', time: new Date('2026-11-28T10:00:00Z') });
    const nearer = stored({ itemId: 'near', time: new Date('2026-12-02T10:00:00Z') });
    expect(settledFrom([older, nearer], line)).toBe(nearer);
  });
});

describe('noteOf', () => {
  it('is the shop, with what was written along a transfer', () => {
    expect(noteOf({ description: 'Сільпо', comment: undefined } as never)).toBe('Сільпо');
    expect(noteOf({ description: 'Анна К.', comment: 'за обід' } as never)).toBe('Анна К. · за обід');
    expect(noteOf({ description: '  ', comment: '' } as never)).toBeNull();
  });
});

describe('openingBalanceNote', () => {
  it('speaks the language of whoever connected the bank, English when the app has no such language', () => {
    expect(openingBalanceNote('uk')).toBe('Початковий залишок');
    expect(openingBalanceNote('ru')).toBe('Начальный остаток');
    expect(openingBalanceNote('de')).toBe('Opening balance');
    expect(openingBalanceNote(undefined)).toBe('Opening balance');
  });
});
