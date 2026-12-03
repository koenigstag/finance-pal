import { addDays, addMonths, addYears, differenceInCalendarDays, differenceInCalendarMonths, format, parse } from 'date-fns';
import { validColor } from '@/components/appearance/appearance';
import type { Account } from '@/features/accounts/queries';
import type { Category } from '@/features/categories/queries';
import type { Period } from '@/features/period/period';
import { convertMoney, sumMoney } from '@/lib/money';
import type { OverviewDays } from './queries';

export const OVERVIEW_TYPES = ['expense', 'income'] as const;
export type OverviewType = (typeof OVERVIEW_TYPES)[number];

// For what has no color of its own: money filed under no category, or a category or debt without one.
// The app's gray for money that is neither coming in nor going out.
export const NEUTRAL_COLOR = '#95949a';

/** What money went on or came from: a category, a debt account, or nothing it was filed under. */
export type OverviewSource =
  | { kind: 'category'; category: Category }
  | { kind: 'debt'; account: Account }
  | { kind: 'none' };

export interface OverviewRow {
  // 'category:<id>', 'debt:<id>', or 'none'.
  key: string;
  source: OverviewSource;
  // The period's, in the main currency.
  total: string;
  // Of the tab's total, from 0 to 1.
  share: number;
}

/**
 * What a column of the chart stands for: a day while the period is a couple of months at most, a
 * month for anything up to three years — a year among them — and a year beyond that, so the columns
 * stay few enough to read on a phone.
 */
export type OverviewUnit = 'day' | 'month' | 'year';
const MAX_DAY_COLUMNS = 62;
const MAX_MONTH_COLUMNS = 36;

export interface OverviewColumn {
  // Its place in the chart, from 1.
  index: number;
  // The first day of the day, month or year it stands for, yyyy-MM-dd.
  start: string;
  total: string;
  // What it went on, in the order of the tab's rows; nothing that came to zero.
  parts: { key: string; amount: string }[];
}

export interface OverviewTab {
  total: string;
  // Largest first.
  rows: OverviewRow[];
  // A column for every day, month or year of the period, those with nothing included.
  columns: OverviewColumn[];
  // Over the days of the period that have come, today's included; null while none has.
  perDay: string | null;
  perWeek: string | null;
}

export interface OverviewView {
  expense: OverviewTab;
  income: OverviewTab;
  // What each column of the chart stands for.
  unit: OverviewUnit;
  // The column today falls in, from 1; null when it's outside the period.
  todayColumn: number | null;
  // Currencies no rate converts, whose amounts are left out of everything.
  missingCurrencyIds: number[];
}

export interface OverviewViewInput {
  days: OverviewDays;
  period: Period;
  now: Date;
  // Archived ones included: money in a month gone by can belong to one put away since.
  categories: Category[];
  accounts: Account[];
  mainCurrencyId: number;
  // The rate from one currency to another, or null without one.
  rate: (fromCurrencyId: number, toCurrencyId: number) => string | null;
}

/**
 * A period's money as the overview shows it, a tab each for what was spent and what was received:
 * per category and debt, per day (or month, or year), and on average. Everything is in the main
 * currency, at the app's rates; a currency without a rate is left out and named, never guessed.
 */
export function buildOverview({ days, period, now, categories, accounts, mainCurrencyId, rate }: OverviewViewInput): OverviewView {
  const missing = new Set<number>();
  const toMain = (amount: string, currencyId: number): string | null => {
    if (currencyId === mainCurrencyId) {
      return amount;
    }
    const found = rate(currencyId, mainCurrencyId);
    if (found === null) {
      missing.add(currencyId);
      return null;
    }
    return convertMoney(amount, found);
  };
  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  // Undefined for one gone from the lists since, which the next refetch of them settles.
  const sourceOf = (entry: OverviewDays[number]): { key: string; source: OverviewSource } | undefined => {
    if (entry.accountId) {
      const account = accountsById.get(entry.accountId);
      return account && { key: `debt:${account.id}`, source: { kind: 'debt', account } };
    }
    if (entry.categoryId) {
      const category = categoriesById.get(entry.categoryId);
      return category && { key: `category:${category.id}`, source: { kind: 'category', category } };
    }
    return { key: 'none', source: { kind: 'none' } };
  };
  const today = format(now, DAY_FORMAT);
  const span = spanOf(period, days, today);
  const unit = unitOf(span);
  const columns = columnsOf(span, unit);
  const columnIndex = new Map(columns.map((start, offset) => [start, offset + 1]));
  const columnOf = (day: string) => columnIndex.get(columnStart(day, unit)) ?? 0;
  const counted = today < span.from ? 0 : differenceInCalendarDays(parseDay(today < span.to ? today : span.to), parseDay(span.from)) + 1;

  const tab = (type: OverviewType): OverviewTab => {
    const sources = new Map<string, OverviewSource>();
    // Each row's amounts, by column.
    const amounts = new Map<string, Map<number, string[]>>();
    for (const entry of days) {
      const found = entry.type === type ? sourceOf(entry) : undefined;
      const amount = found && toMain(entry.amount, entry.currencyId);
      if (!found || amount === undefined || amount === null || entry.day < span.from || entry.day > span.to) {
        continue;
      }
      const column = columnOf(entry.day);
      sources.set(found.key, found.source);
      const byColumn = amounts.get(found.key) ?? new Map<number, string[]>();
      byColumn.set(column, [...(byColumn.get(column) ?? []), amount]);
      amounts.set(found.key, byColumn);
    }

    const totals = [...sources].map(([key, source]) => ({
      key,
      source,
      total: sumMoney([...(amounts.get(key)?.values() ?? [])].flat()),
    }));
    totals.sort((a, b) => Number(b.total) - Number(a.total) || nameOf(a.source).localeCompare(nameOf(b.source)));
    const total = sumMoney(['0.00', ...totals.map((row) => row.total)]);
    const rows = totals.map((row) => ({ ...row, share: shareOf(row.total, total) }));

    const columnList = columns.map((start, offset): OverviewColumn => {
      const index = offset + 1;
      const parts = rows
        .map((row) => ({ key: row.key, amount: sumMoney(['0.00', ...(amounts.get(row.key)?.get(index) ?? [])]) }))
        .filter((part) => /[1-9]/.test(part.amount));
      return { index, start, total: sumMoney(['0.00', ...parts.map((part) => part.amount)]), parts };
    });

    return {
      total,
      rows,
      columns: columnList,
      perDay: counted > 0 ? average(total, counted, 1) : null,
      perWeek: counted > 0 ? average(total, counted, 7) : null,
    };
  };

  const expense = tab('expense');
  const income = tab('income');
  const todayColumn = today < span.from || today > span.to ? null : columnOf(today);
  return { expense, income, unit, todayColumn, missingCurrencyIds: [...missing] };
}

const DAY_FORMAT = 'yyyy-MM-dd';

function parseDay(day: string): Date {
  return parse(day, DAY_FORMAT, new Date());
}

/**
 * The days the overview covers, both ends included: the period's own, or for all time from the
 * first day anything happened to today.
 */
function spanOf(period: Period, days: OverviewDays, today: string): { from: string; to: string } {
  if (period.kind !== 'all') {
    return { from: period.from, to: period.to };
  }
  const first = days.reduce((earliest, entry) => (entry.day < earliest ? entry.day : earliest), today);
  return { from: first, to: today };
}

function unitOf({ from, to }: { from: string; to: string }): OverviewUnit {
  if (differenceInCalendarDays(parseDay(to), parseDay(from)) < MAX_DAY_COLUMNS) {
    return 'day';
  }
  return differenceInCalendarMonths(parseDay(to), parseDay(from)) < MAX_MONTH_COLUMNS ? 'month' : 'year';
}

// The first day of the day, month or year a day falls in.
function columnStart(day: string, unit: OverviewUnit): string {
  return unit === 'day' ? day : unit === 'month' ? `${day.slice(0, 7)}-01` : `${day.slice(0, 4)}-01-01`;
}

// Where each column starts, in order, from the one the span starts in to the one it ends in.
function columnsOf(span: { from: string; to: string }, unit: OverviewUnit): string[] {
  const step = unit === 'day' ? addDays : unit === 'month' ? addMonths : addYears;
  const starts: string[] = [];
  for (let start = columnStart(span.from, unit); start <= span.to; start = format(step(parseDay(start), 1), DAY_FORMAT)) {
    starts.push(start);
  }
  return starts;
}

/**
 * The first rows of a tab, and the rest folded into one, with what they add up to. Folding a single
 * row would only hide it behind another, so up to one more than `shown` are all shown.
 */
export function foldRows(
  rows: OverviewRow[],
  shown = 3,
): { shown: OverviewRow[]; more: { rows: OverviewRow[]; total: string; share: number } | null } {
  if (rows.length <= shown + 1) {
    return { shown: rows, more: null };
  }
  const rest = rows.slice(shown);
  return {
    shown: rows.slice(0, shown),
    more: { rows: rest, total: sumMoney(rest.map((row) => row.total)), share: rest.reduce((sum, row) => sum + row.share, 0) },
  };
}

/** The color a source's money is drawn in. */
export function sourceColor(source: OverviewSource): string {
  const color = source.kind === 'category' ? source.category.color : source.kind === 'debt' ? source.account.color : null;
  return validColor(color) ?? NEUTRAL_COLOR;
}

// The name it goes by, or '' for nothing filed (which a page names in its own language).
function nameOf(source: OverviewSource): string {
  return source.kind === 'category' ? source.category.name : source.kind === 'debt' ? source.account.name : '';
}

// Display only, like the formatting it goes to: the float never feeds back into stored or summed money.
function average(total: string, days: number, per: number): string {
  return ((Number(total) / days) * per).toFixed(2);
}

function shareOf(amount: string, total: string): number {
  const whole = Number(total);
  return whole > 0 ? Number(amount) / whole : 0;
}
