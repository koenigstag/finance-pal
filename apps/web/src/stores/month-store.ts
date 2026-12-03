import { makeAutoObservable } from 'mobx';

/**
 * The month the pages that go a month at a time — transactions, budget and overview — are on, as
 * YYYY-MM: moving to another month on one of them takes the others there too. Each page also keeps
 * it in its URL, which is what a reload or a shared link goes by. Never stored: the app opens on the
 * current month.
 *
 * The transactions and the overview can show other periods too — a day, a week, a year, all time,
 * any run of days — and share whichever it is. While it isn't a month, `period` holds it as their
 * URL does, so either tab leads back to it; the budget stays on a month, and moving it to another
 * one takes the other two back to months as well.
 */
export class MonthStore {
  // Null until one of those pages has been shown.
  month: string | null = null;
  // The transactions' and the overview's `period=`, or null while they show a month.
  period: string | null = null;

  constructor() {
    makeAutoObservable(this, {}, { autoBind: true });
  }

  /** A month shown on the budget. */
  setMonth(month: string): void {
    if (month !== this.month) {
      this.period = null;
    }
    this.month = month;
  }

  /**
   * What the transactions or the overview show: a month (period null), or another period, with the
   * month the budget should open on — or null to leave it where it is.
   */
  showPeriod(period: string | null, month: string | null): void {
    this.period = period;
    if (month !== null) {
      this.month = month;
    }
  }
}
