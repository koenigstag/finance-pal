import { convertMoney } from '@ft/shared-contracts';

// How far apart a payment the bank reports and a transaction already in the app may be dated and
// still be the same money. A planned one is paid a few days early as often as on the day, and a
// bill now and then a week late; a person enters a payment as they make it, so what they entered a
// day before is the furthest back that's likely to be the one the bank is now reporting.
export const PLANNED_AHEAD_DAYS = 3;
export const SERIES_LATE_DAYS = 7;
export const ENTERED_BEFORE_DAYS = 1;

// A planned amount is a forecast: a subscription charged in dollars comes to a little more or less
// each month, and a bill goes up. What someone entered by hand is what they paid, to the kopiyka.
export const PLANNED_TOLERANCE_PERCENT = 10n;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A transaction that may be the one a bank's notification is about. */
export interface PaymentCandidate {
  id: string;
  date: Date;
  amount: string;
  categoryId: string | null;
  recurringRuleId: string | null;
}

/** What the bank says was paid: when, how much, and the category the group's rules gave it, if any. */
export interface ReportedPayment {
  at: Date;
  amount: string;
  categoryId: string | null;
}

/**
 * The window of dates to look in for a payment reported at `at`: from the earliest a series'
 * occurrence could have been due and still be paid now, to the latest a plan could be paid early.
 * The candidates in it are narrowed further by paymentMatch.
 */
export function candidateWindow(at: Date): { from: Date; to: Date } {
  return {
    from: new Date(at.getTime() - SERIES_LATE_DAYS * DAY_MS),
    to: new Date(at.getTime() + PLANNED_AHEAD_DAYS * DAY_MS),
  };
}

/**
 * Of the transactions on the account the bank reports a payment for — the same type, none of them
 * recorded from a notification already — the one that payment is, or null when there isn't exactly
 * one. A wrong guess hides a payment inside another one, where nobody will look for it, while no
 * guess at all only leaves the payment recorded twice, in plain sight; so it only ever takes one
 * that nothing else could be.
 *
 * - **Planned**: a series' occurrence, or anything dated after the payment. Paid up to three days
 *   early, or for a series up to a week late (it has landed on its own by then), and within 10% of
 *   its amount.
 * - **Entered**: what someone recorded by hand, up to a day before the payment, for the same amount.
 *
 * Either way, not filed under a different category from the one the group's rules gave the payment.
 * When several fit, the one for exactly the amount wins, if only one is; otherwise none does.
 */
export function paymentMatch(candidates: readonly PaymentCandidate[], payment: ReportedPayment): PaymentCandidate | null {
  const paid = cents(payment.amount);
  const fitting = candidates.filter((candidate) => fits(candidate, payment, paid));
  if (fitting.length === 1) {
    return fitting[0];
  }
  const exact = fitting.filter((candidate) => cents(candidate.amount) === paid);
  return exact.length === 1 ? exact[0] : null;
}

function fits(candidate: PaymentCandidate, payment: ReportedPayment, paid: bigint): boolean {
  if (candidate.categoryId !== null && payment.categoryId !== null && candidate.categoryId !== payment.categoryId) {
    return false;
  }
  const at = payment.at.getTime();
  const date = candidate.date.getTime();
  const amount = cents(candidate.amount);
  const planned = candidate.recurringRuleId !== null || date > at;
  if (planned) {
    const earliest = at - (candidate.recurringRuleId !== null ? SERIES_LATE_DAYS : 0) * DAY_MS;
    return date >= earliest && date <= at + PLANNED_AHEAD_DAYS * DAY_MS && withinTolerance(amount, paid);
  }
  return date >= at - ENTERED_BEFORE_DAYS * DAY_MS && amount === paid;
}

// |planned − paid| ≤ 10% of what was planned.
function withinTolerance(planned: bigint, paid: bigint): boolean {
  const difference = planned > paid ? planned - paid : paid - planned;
  return difference * 100n <= planned * PLANNED_TOLERANCE_PERCENT;
}

// In kopiykas, so "125.5" and "125.50" are the same amount.
function cents(amount: string): bigint {
  return BigInt(convertMoney(amount, '1').replace('.', ''));
}
