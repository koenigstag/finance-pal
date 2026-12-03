import { fireEvent, render, screen } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { ALL_TIME, dayPeriod, monthPeriod, weekPeriod, yearPeriod, type Period } from './period';
import { PeriodSheet } from './period-sheet';

const MONDAY = 1;

const setup = (period: Period) => {
  const onChange = vi.fn();
  const onOpenChange = vi.fn();
  render(<PeriodSheet open onOpenChange={onOpenChange} period={period} weekStartsOn={MONDAY} onChange={onChange} />);
  return { onChange, onOpenChange };
};

const tile = (name: RegExp) => screen.getByRole('button', { name });
const day = (name: RegExp) => screen.getByRole('button', { name });

describe('PeriodSheet', () => {
  beforeAll(async () => {
    // Only the clock: the dialog's own timers stay real.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 3, 10, 0));
    await i18n.changeLanguage('en');
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it('marks the kind of period on screen', () => {
    setup(monthPeriod('2026-12-01'));

    expect(tile(/^Month/).getAttribute('aria-current')).toBe('true');
    expect(tile(/^Week/).getAttribute('aria-current')).toBeNull();
  });

  it("offers the week, month and year going on now, and today's day", () => {
    const { onChange, onOpenChange } = setup(monthPeriod('2026-12-01'));

    fireEvent.click(tile(/^Week/));
    expect(onChange).toHaveBeenLastCalledWith(weekPeriod('2026-12-03', MONDAY));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(tile(/^Today/));
    expect(onChange).toHaveBeenLastCalledWith(dayPeriod('2026-12-03'));

    fireEvent.click(tile(/^Year/));
    expect(onChange).toHaveBeenLastCalledWith(yearPeriod('2026-12-03'));

    fireEvent.click(tile(/^All time/));
    expect(onChange).toHaveBeenLastCalledWith(ALL_TIME);
  });

  it('looking back, offers the ones the period on screen starts in', () => {
    const { onChange } = setup(monthPeriod('2025-03-01'));

    fireEvent.click(tile(/^Year/));
    expect(onChange).toHaveBeenLastCalledWith(yearPeriod('2025-03-01'));
  });

  it('picks a day from a calendar', () => {
    const { onChange } = setup(monthPeriod('2026-12-01'));

    fireEvent.click(tile(/^Choose a day/));
    fireEvent.click(day(/December 14, 2026/));

    expect(onChange).toHaveBeenLastCalledWith(dayPeriod('2026-12-14'));
  });

  it('picks a run of days, its first and then its last, whichever comes first on the calendar', () => {
    const { onChange } = setup(monthPeriod('2026-12-01'));

    fireEvent.click(tile(/^Choose dates/));
    fireEvent.click(day(/December 18, 2026/));
    fireEvent.click(day(/December 5, 2026/));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(onChange).toHaveBeenLastCalledWith({ kind: 'range', from: '2026-12-05', to: '2026-12-18' });
  });

  it('goes back from a calendar to the menu', () => {
    setup(monthPeriod('2026-12-01'));

    fireEvent.click(tile(/^Choose a day/));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(tile(/^Month/)).toBeTruthy();
  });
});
