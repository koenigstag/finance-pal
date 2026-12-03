import {
  addDays,
  addMonths,
  addYears,
  differenceInCalendarDays,
  endOfDay,
  endOfMonth,
  endOfYear,
  format,
  isValid,
  parse,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
  type Day,
} from 'date-fns';
import { capitalizeFirst } from '@/lib/text';

// A calendar day, as the URL and the calendars hold it.
const DAY_FORMAT = 'yyyy-MM-dd';

export type PeriodKind = 'all' | 'day' | 'week' | 'month' | 'year' | 'range';

/**
 * The stretch of time the transactions list shows: everything there is, or the days from one to
 * another, both included, as yyyy-MM-dd in the device's time zone.
 *
 * The kind says how the arrows step through it — a day, a week, a month or a year at a time, or a
 * range by its own length — and which choice in the period menu it is. It always follows from the
 * days themselves (see rangePeriod): a range that is exactly a month is that month.
 */
export type Period = { kind: 'all' } | { kind: Exclude<PeriodKind, 'all'>; from: string; to: string };

export const ALL_TIME: Period = { kind: 'all' };

function toDay(date: Date): string {
  return format(date, DAY_FORMAT);
}

// Local midnight of the day.
function fromDay(day: string): Date {
  return parse(day, DAY_FORMAT, new Date());
}

// Only a day the calendar has: 2026-02-30 is no day at all.
function isDay(text: string): boolean {
  const date = fromDay(text);
  return isValid(date) && toDay(date) === text;
}

export function dayPeriod(day: string): Period {
  return { kind: 'day', from: day, to: day };
}

/** The week the day falls in, starting on the day the profile says weeks start on. */
export function weekPeriod(day: string, weekStartsOn: number): Period {
  const first = startOfWeek(fromDay(day), { weekStartsOn: weekStartsOn as Day });
  return { kind: 'week', from: toDay(first), to: toDay(addDays(first, 6)) };
}

/** The month the day falls in. */
export function monthPeriod(day: string): Period {
  const date = fromDay(day);
  return { kind: 'month', from: toDay(startOfMonth(date)), to: toDay(endOfMonth(date)) };
}

/** The year the day falls in. */
export function yearPeriod(day: string): Period {
  const date = fromDay(day);
  return { kind: 'year', from: toDay(startOfYear(date)), to: toDay(endOfYear(date)) };
}

/**
 * The days from one to the other, whichever way round they were picked, named for what they are:
 * a single day is a day, the first to the last of a month is that month, and so on — so the arrows
 * step through it the way it reads, and the menu marks the choice it amounts to.
 */
export function rangePeriod(a: string, b: string, weekStartsOn: number): Period {
  const [from, to] = a <= b ? [a, b] : [b, a];
  const start = fromDay(from);
  if (from === to) {
    return dayPeriod(from);
  }
  if (from === toDay(startOfMonth(start)) && to === toDay(endOfMonth(start))) {
    return { kind: 'month', from, to };
  }
  if (from === toDay(startOfYear(start)) && to === toDay(endOfYear(start))) {
    return { kind: 'year', from, to };
  }
  if (differenceInCalendarDays(fromDay(to), start) === 6 && start.getDay() === weekStartsOn) {
    return { kind: 'week', from, to };
  }
  return { kind: 'range', from, to };
}

/**
 * The period before (-1) or after (1) this one, of the same kind: the day, week, month or year
 * next to it, or for a range of days the as many days either side of it. All time has nothing
 * either side, and stays as it is.
 */
export function shiftPeriod(period: Period, delta: number): Period {
  if (period.kind === 'all') {
    return period;
  }
  const from = fromDay(period.from);
  switch (period.kind) {
    case 'day':
      return dayPeriod(toDay(addDays(from, delta)));
    case 'week':
      return { kind: 'week', from: toDay(addDays(from, 7 * delta)), to: toDay(addDays(from, 7 * delta + 6)) };
    case 'month':
      return monthPeriod(toDay(addMonths(from, delta)));
    case 'year':
      return yearPeriod(toDay(addYears(from, delta)));
    case 'range': {
      const length = differenceInCalendarDays(fromDay(period.to), from) + 1;
      const start = addDays(from, delta * length);
      return { kind: 'range', from: toDay(start), to: toDay(addDays(start, length - 1)) };
    }
  }
}

/** Whether the day, yyyy-MM-dd, is one of the period's. */
export function periodHasDay(period: Period, day: string): boolean {
  return period.kind === 'all' || (period.from <= day && day <= period.to);
}

/**
 * The day the menu's week, month and year are taken around: today while the period has it — the
 * week, month or year that is going on now — or else where the period starts, so a look back at
 * March last year turns into that March's week or that year, rather than jumping back to now.
 */
export function periodAnchor(period: Period, today: string): string {
  return period.kind === 'all' || periodHasDay(period, today) ? today : period.from;
}

/** The bounds to ask the API for: from the very start of the first day to the end of the last. */
export function periodBounds(period: Period): { dateFrom?: string; dateTo?: string } {
  if (period.kind === 'all') {
    return {};
  }
  return { dateFrom: startOfDay(fromDay(period.from)).toISOString(), dateTo: endOfDay(fromDay(period.to)).toISOString() };
}

// --- In the URL --------------------------------------------------------------------------------
//
// A month is `month=2026-12`, as on the budget, which goes by the same parameter. Anything else is
// `period=`, shaped by what it is: `all`, a year (`2026`), a day (`2026-12-03`), or the first and
// last days of a week or any other run of days (`2026-11-30_2026-12-06`). Only characters a URL
// carries as they are, so a shared link stays readable.

const YEAR_PARAM = /^\d{4}$/;
const RANGE_PARAM = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/;

/**
 * The period in a word, as the URL writes it: `2026-12` for a month, and otherwise what `period=`
 * holds. The same for the same days, so it also keys lists, queries and the strip of periods.
 */
export function periodKey(period: Period): string {
  switch (period.kind) {
    case 'all':
      return 'all';
    case 'month':
      return period.from.slice(0, 7);
    case 'day':
      return period.from;
    case 'year':
      return period.from.slice(0, 4);
    default:
      return `${period.from}_${period.to}`;
  }
}

/** What `period=` holds for the period; null for a month, which `month=` holds instead. */
export function toPeriodParam(period: Period): string | null {
  return period.kind === 'month' ? null : periodKey(period);
}

/**
 * The period the URL names: `period=` if it holds one, and otherwise the month — `month=`, or
 * failing that the month the pages that go a month at a time were last on (given as monthKey,
 * yyyy-MM, already settled).
 */
export function parsePeriodParam(param: string | null, monthKey: string, weekStartsOn: number): Period {
  if (param === 'all') {
    return ALL_TIME;
  }
  if (param && YEAR_PARAM.test(param)) {
    return yearPeriod(`${param}-01-01`);
  }
  if (param && isDay(param)) {
    return dayPeriod(param);
  }
  const range = param ? RANGE_PARAM.exec(param) : null;
  if (range && isDay(range[1]) && isDay(range[2])) {
    return rangePeriod(range[1], range[2], weekStartsOn);
  }
  return monthPeriod(`${monthKey}-01`);
}

/** The URL's parameters with the period in them, everything else (the filters) kept as it was. */
export function withPeriodParams(current: URLSearchParams, period: Period): URLSearchParams {
  const next = new URLSearchParams(current);
  next.delete(period.kind === 'month' ? 'period' : 'month');
  next.set(period.kind === 'month' ? 'month' : 'period', periodKey(period));
  return next;
}

// --- In words ----------------------------------------------------------------------------------

/**
 * The period as the header and the menu name it: "December 2026", "2026", "3 December", "30 Nov –
 * 6 Dec". A day or a run of days leaves its year out while it is this year's, as a calendar does.
 */
export function formatPeriod(period: Period, locale: string, allTimeLabel: string, now = new Date()): string {
  if (period.kind === 'all') {
    return allTimeLabel;
  }
  const from = fromDay(period.from);
  const to = fromDay(period.to);
  if (period.kind === 'month') {
    return capitalizeFirst(new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(from), locale);
  }
  if (period.kind === 'year') {
    return new Intl.DateTimeFormat(locale, { year: 'numeric' }).format(from);
  }
  const thisYear = from.getFullYear() === now.getFullYear() && to.getFullYear() === now.getFullYear();
  const year = thisYear ? {} : ({ year: 'numeric' } as const);
  if (period.kind === 'day') {
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', ...year }).format(from);
  }
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...year }).formatRange(from, to);
}
