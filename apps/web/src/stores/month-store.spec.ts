import { describe, expect, it } from 'vitest';
import { periodSearch } from '@/lib/page-month';
import { MonthStore } from './month-store';

describe('MonthStore', () => {
  it('keeps the shared period while the budget opens on the same month', () => {
    const store = new MonthStore();
    store.showPeriod('2026', '2026-03');

    // The budget, opened from the tab on the month the transactions left it on.
    store.setMonth('2026-03');

    expect(store.period).toBe('2026');
    expect(periodSearch(store.period, store.month)).toBe('?period=2026');
  });

  it('takes the transactions and the overview back to months once the budget moves to another one', () => {
    const store = new MonthStore();
    store.showPeriod('2026', '2026-03');

    store.setMonth('2026-04');

    expect(store.period).toBeNull();
    expect(periodSearch(store.period, store.month, new Date(2026, 11, 3))).toBe('?month=2026-04');
  });

  it('leaves the month where it is for a period that has it', () => {
    const store = new MonthStore();
    store.setMonth('2026-12');

    store.showPeriod('all', null);

    expect(store.month).toBe('2026-12');
  });
});
