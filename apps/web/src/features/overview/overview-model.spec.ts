import { describe, expect, it } from 'vitest';
import type { Account } from '@/features/accounts/queries';
import type { Category } from '@/features/categories/queries';
import { ALL_TIME, dayPeriod, monthPeriod, weekPeriod, yearPeriod, type Period } from '@/features/period/period';
import { buildOverview, foldRows, NEUTRAL_COLOR, sourceColor, type OverviewRow, type OverviewViewInput } from './overview-model';
import type { OverviewDays } from './queries';

const groupId = '11111111-1111-4111-8111-111111111111';
const UAH = 1;
const USD = 2;
const EUR = 3;

const category = (id: string, name: string, type: Category['type'], color: string | null = null): Category => ({
  id,
  currencyId: null,
  groupId,
  parentId: null,
  type,
  name,
  icon: null,
  color,
  sortOrder: 0,
  archived: false,
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});
const loan = {
  id: 'loan',
  groupId,
  type: 'debt',
  name: 'Loan',
  currencyId: UAH,
  isFavourite: false,
  icon: null,
  color: '#3366cc',
  description: null,
  isIncludedInBalance: true,
  notificationBank: null,
  notificationCard: null,
  sortOrder: 0,
  archived: false,
  archivedAt: null,
  balance: '0.00',
  plannedBalance: '0.00',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} satisfies Account;
const categories = [
  category('groceries', 'Groceries', 'expense', '#22aa55'),
  category('cafe', 'Cafe', 'expense'),
  category('salary', 'Salary', 'income'),
];

const entry = (
  day: string,
  amount: string,
  { type = 'expense', categoryId = null, accountId = null, currencyId = UAH }: Partial<OverviewDays[number]> = {},
): OverviewDays[number] => ({ day: `2026-10-${day}`, type, categoryId, accountId, currencyId, amount });

const input = (days: OverviewDays, now = new Date(2026, 9, 12, 15), period: Period = monthPeriod('2026-10-01')): OverviewViewInput => ({
  days,
  period,
  now,
  categories,
  accounts: [loan],
  mainCurrencyId: UAH,
  rate: (from, to) => (from === USD && to === UAH ? '41' : null),
});

describe('buildOverview', () => {
  it('adds up each category and debt for the month, largest first, with its share', () => {
    const view = buildOverview(
      input([
        entry('01', '300.00', { categoryId: 'groceries' }),
        entry('03', '200.00', { categoryId: 'groceries' }),
        entry('03', '100.00', { categoryId: 'cafe' }),
        entry('05', '400.00', { accountId: 'loan' }),
        entry('05', '9000.00', { type: 'income', categoryId: 'salary' }),
      ]),
    );
    expect(view.expense.total).toBe('1000.00');
    expect(view.expense.rows.map((row) => [row.key, row.total, row.share])).toEqual([
      ['category:groceries', '500.00', 0.5],
      ['debt:loan', '400.00', 0.4],
      ['category:cafe', '100.00', 0.1],
    ]);
    expect(view.income.total).toBe('9000.00');
    expect(view.income.rows.map((row) => row.key)).toEqual(['category:salary']);
  });

  it('lays out a column for every day of the month, each split in the order of the rows', () => {
    const view = buildOverview(
      input([
        entry('03', '100.00', { categoryId: 'cafe' }),
        entry('03', '200.00', { categoryId: 'groceries' }),
        entry('01', '300.00', { categoryId: 'groceries' }),
      ]),
    );
    expect(view.unit).toBe('day');
    expect(view.todayColumn).toBe(12);
    expect(view.expense.columns).toHaveLength(31);
    expect(view.expense.columns[0]).toEqual({
      index: 1,
      start: '2026-10-01',
      total: '300.00',
      parts: [{ key: 'category:groceries', amount: '300.00' }],
    });
    expect(view.expense.columns[1]).toEqual({ index: 2, start: '2026-10-02', total: '0.00', parts: [] });
    expect(view.expense.columns[2].parts).toEqual([
      { key: 'category:groceries', amount: '200.00' },
      { key: 'category:cafe', amount: '100.00' },
    ]);
  });

  it('converts into the main currency, and names a currency without a rate rather than guessing', () => {
    const view = buildOverview(
      input([
        entry('02', '10.00', { categoryId: 'groceries', currencyId: USD }),
        entry('02', '50.00', { categoryId: 'groceries', currencyId: EUR }),
      ]),
    );
    expect(view.expense.total).toBe('410.00');
    expect(view.missingCurrencyIds).toEqual([EUR]);
  });

  it('keeps what was filed under nothing as a row of its own', () => {
    const view = buildOverview(input([entry('04', '70.00')]));
    expect(view.expense.rows).toEqual([{ key: 'none', source: { kind: 'none' }, total: '70.00', share: 1 }]);
  });

  it('averages over the days that have come in this month, today included', () => {
    const view = buildOverview(input([entry('01', '1200.00', { categoryId: 'groceries' })]));
    // The 12th: twelve days so far.
    expect(view.expense.perDay).toBe('100.00');
    expect(view.expense.perWeek).toBe('700.00');
  });

  it('averages over the whole of a month gone by, and not at all over one still to come', () => {
    const days = [entry('01', '3100.00', { categoryId: 'groceries' })];
    expect(buildOverview(input(days, new Date(2026, 10, 20))).expense.perDay).toBe('100.00');
    const ahead = buildOverview(input(days, new Date(2026, 8, 20)));
    expect(ahead.expense.perDay).toBeNull();
    expect(ahead.expense.perWeek).toBeNull();
  });

  it('is empty for a month with nothing in it', () => {
    const view = buildOverview(input([]));
    expect(view.expense).toMatchObject({ total: '0.00', rows: [], perDay: '0.00', perWeek: '0.00' });
    expect(view.expense.columns.every((column) => column.parts.length === 0)).toBe(true);
  });

  it('lays a year out a month to a column, with the averages over its days so far', () => {
    const view = buildOverview(
      input(
        [
          { ...entry('05', '300.00', { categoryId: 'groceries' }), day: '2026-02-05' },
          { ...entry('12', '500.00', { categoryId: 'groceries' }), day: '2026-10-12' },
        ],
        new Date(2026, 9, 12, 15),
        yearPeriod('2026-10-12'),
      ),
    );
    expect(view.unit).toBe('month');
    expect(view.todayColumn).toBe(10);
    expect(view.expense.columns.map((column) => [column.start, column.total])).toEqual([
      ['2026-01-01', '0.00'],
      ['2026-02-01', '300.00'],
      ...['03', '04', '05', '06', '07', '08', '09'].map((month) => [`2026-${month}-01`, '0.00']),
      ['2026-10-01', '500.00'],
      ['2026-11-01', '0.00'],
      ['2026-12-01', '0.00'],
    ]);
    expect(view.expense.total).toBe('800.00');
    // 2026-10-12 is the 285th day of the year.
    expect(view.expense.perDay).toBe((800 / 285).toFixed(2));
  });

  it('lays a week out a day to a column, and a single day as one', () => {
    const week = buildOverview(input([entry('07', '70.00')], undefined, weekPeriod('2026-10-07', 1)));
    expect(week.expense.columns.map((column) => column.start)).toEqual([
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
      '2026-10-10',
      '2026-10-11',
    ]);
    // A week gone by: all seven days count.
    expect(week.expense.perDay).toBe('10.00');

    const day = buildOverview(input([entry('07', '70.00'), entry('08', '5.00')], undefined, dayPeriod('2026-10-07')));
    expect(day.expense.columns).toHaveLength(1);
    expect(day.expense.total).toBe('70.00');
  });

  it('runs all time from the first day anything happened to today, a year to a column once it is long', () => {
    const days = [
      { ...entry('01', '100.00'), day: '2021-03-01' },
      { ...entry('01', '200.00'), day: '2026-10-01' },
    ];
    const view = buildOverview(input(days, undefined, ALL_TIME));
    expect(view.unit).toBe('year');
    expect(view.expense.columns.map((column) => [column.start, column.total])).toEqual([
      ['2021-01-01', '100.00'],
      ['2022-01-01', '0.00'],
      ['2023-01-01', '0.00'],
      ['2024-01-01', '0.00'],
      ['2025-01-01', '0.00'],
      ['2026-01-01', '200.00'],
    ]);
    expect(view.todayColumn).toBe(6);

    const short = buildOverview(input([entry('01', '100.00')], undefined, ALL_TIME));
    // From the 1st to today, the 12th.
    expect(short.unit).toBe('day');
    expect(short.expense.columns).toHaveLength(12);
  });
});

describe('foldRows', () => {
  const rows = (count: number): OverviewRow[] =>
    Array.from({ length: count }, (_, index) => ({
      key: `category:${index}`,
      source: { kind: 'none' },
      total: `${10 - index}.00`,
      share: 0.1,
    }));

  it('shows the first three and folds the rest into one, with their total', () => {
    const folded = foldRows(rows(6));
    expect(folded.shown.map((row) => row.key)).toEqual(['category:0', 'category:1', 'category:2']);
    expect(folded.more).toMatchObject({ total: '18.00' });
    expect(folded.more?.rows).toHaveLength(3);
    expect(folded.more?.share).toBeCloseTo(0.3);
  });

  it('shows a single row left over rather than folding it away', () => {
    expect(foldRows(rows(4))).toMatchObject({ more: null });
    expect(foldRows(rows(4)).shown).toHaveLength(4);
  });
});

describe('sourceColor', () => {
  it("takes the category's or the debt's own color, and gray without one", () => {
    expect(sourceColor({ kind: 'category', category: categories[0] })).toBe('#22aa55');
    expect(sourceColor({ kind: 'debt', account: loan })).toBe('#3366cc');
    expect(sourceColor({ kind: 'category', category: categories[1] })).toBe(NEUTRAL_COLOR);
    expect(sourceColor({ kind: 'none' })).toBe(NEUTRAL_COLOR);
  });
});
