import { describe, expect, it } from 'vitest';
import {
  ALL_TIME,
  dayPeriod,
  formatPeriod,
  monthPeriod,
  parsePeriodParam,
  periodAnchor,
  periodBounds,
  rangePeriod,
  shiftPeriod,
  toPeriodParam,
  weekPeriod,
  withPeriodParams,
  yearPeriod,
  type Period,
} from './period';

const MONDAY = 1;
const SUNDAY = 0;

describe('the periods', () => {
  it('takes the week, the month and the year around a day', () => {
    // 2026-12-03 is a Thursday.
    expect(weekPeriod('2026-12-03', MONDAY)).toEqual({ kind: 'week', from: '2026-11-30', to: '2026-12-06' });
    expect(weekPeriod('2026-12-03', SUNDAY)).toEqual({ kind: 'week', from: '2026-11-29', to: '2026-12-05' });
    expect(monthPeriod('2026-02-14')).toEqual({ kind: 'month', from: '2026-02-01', to: '2026-02-28' });
    expect(yearPeriod('2026-12-03')).toEqual({ kind: 'year', from: '2026-01-01', to: '2026-12-31' });
  });

  it('names a run of days for what it is, whichever way round it was picked', () => {
    expect(rangePeriod('2026-12-15', '2026-12-01', MONDAY)).toEqual({ kind: 'range', from: '2026-12-01', to: '2026-12-15' });
    expect(rangePeriod('2026-12-03', '2026-12-03', MONDAY).kind).toBe('day');
    expect(rangePeriod('2026-02-01', '2026-02-28', MONDAY).kind).toBe('month');
    expect(rangePeriod('2026-01-01', '2026-12-31', MONDAY).kind).toBe('year');
    expect(rangePeriod('2026-11-30', '2026-12-06', MONDAY).kind).toBe('week');
    // Seven days that don't start where the week does are just seven days.
    expect(rangePeriod('2026-12-01', '2026-12-07', MONDAY).kind).toBe('range');
  });
});

describe('shiftPeriod', () => {
  it('steps by the kind of period it is', () => {
    expect(shiftPeriod(dayPeriod('2026-12-31'), 1)).toEqual(dayPeriod('2027-01-01'));
    expect(shiftPeriod(weekPeriod('2026-12-03', MONDAY), -1)).toEqual({ kind: 'week', from: '2026-11-23', to: '2026-11-29' });
    expect(shiftPeriod(monthPeriod('2026-01-31'), 1)).toEqual(monthPeriod('2026-02-01'));
    expect(shiftPeriod(yearPeriod('2026-06-01'), -1)).toEqual(yearPeriod('2025-06-01'));
  });

  it('moves a run of days by as many days as it has', () => {
    const range: Period = { kind: 'range', from: '2026-12-01', to: '2026-12-10' };
    expect(shiftPeriod(range, 1)).toEqual({ kind: 'range', from: '2026-12-11', to: '2026-12-20' });
    expect(shiftPeriod(range, -1)).toEqual({ kind: 'range', from: '2026-11-21', to: '2026-11-30' });
  });

  it('leaves all time where it is', () => {
    expect(shiftPeriod(ALL_TIME, 1)).toBe(ALL_TIME);
  });
});

describe('periodAnchor', () => {
  it("is today while the period has it, and the period's first day otherwise", () => {
    expect(periodAnchor(monthPeriod('2026-12-01'), '2026-12-03')).toBe('2026-12-03');
    expect(periodAnchor(monthPeriod('2025-03-01'), '2026-12-03')).toBe('2025-03-01');
    expect(periodAnchor(ALL_TIME, '2026-12-03')).toBe('2026-12-03');
  });
});

describe('periodBounds', () => {
  it('runs from the start of the first day to the end of the last', () => {
    const bounds = periodBounds({ kind: 'range', from: '2026-12-01', to: '2026-12-10' });
    expect(bounds).toEqual({
      dateFrom: new Date(2026, 11, 1).toISOString(),
      dateTo: new Date(new Date(2026, 11, 11).getTime() - 1).toISOString(),
    });
  });

  it('asks for no bounds at all for all time', () => {
    expect(periodBounds(ALL_TIME)).toEqual({});
  });
});

describe('the URL', () => {
  const periods: Period[] = [
    ALL_TIME,
    dayPeriod('2026-12-03'),
    weekPeriod('2026-12-03', MONDAY),
    yearPeriod('2026-12-03'),
    { kind: 'range', from: '2026-12-01', to: '2026-12-15' },
  ];

  it.each(periods)('reads back the period it wrote: %o', (period) => {
    expect(parsePeriodParam(toPeriodParam(period), '2026-01', MONDAY)).toEqual(period);
  });

  it('keeps a month in month=, as the budget and the overview do, and every filter as it was', () => {
    const params = withPeriodParams(new URLSearchParams('period=all&category=c1'), monthPeriod('2026-12-01'));
    expect(params.toString()).toBe('category=c1&month=2026-12');

    const back = withPeriodParams(params, yearPeriod('2026-12-01'));
    expect(back.toString()).toBe('category=c1&period=2026');
  });

  it("falls back to the month for what isn't a period", () => {
    for (const param of [null, '', 'soon', '2026-02-30', '2026-12-01_2026-13-01']) {
      expect(parsePeriodParam(param, '2026-12', MONDAY)).toEqual(monthPeriod('2026-12-01'));
    }
  });
});

describe('formatPeriod', () => {
  const now = new Date(2026, 11, 3);
  // ICU spaces a range's dash with thin spaces; which spaces they are is no business of this test.
  const format = (period: Period, locale = 'en-GB') =>
    formatPeriod(period, locale, 'All time', now).replace(/\s/g, ' ');

  it('names each kind of period', () => {
    expect(format(ALL_TIME)).toBe('All time');
    expect(format(monthPeriod('2026-12-01'))).toBe('December 2026');
    expect(format(monthPeriod('2026-12-01'), 'ru')).toBe('Декабрь 2026 г.');
    expect(format(yearPeriod('2026-12-01'))).toBe('2026');
    expect(format(dayPeriod('2026-12-03'))).toBe('3 December');
    expect(format(weekPeriod('2026-12-03', MONDAY))).toBe('30 Nov – 6 Dec');
  });

  it("leaves this year out of a day or a run of days, but not another year's", () => {
    expect(format(dayPeriod('2025-12-03'))).toBe('3 December 2025');
    expect(format({ kind: 'range', from: '2025-12-29', to: '2026-01-04' })).toBe('29 Dec 2025 – 4 Jan 2026');
  });
});
