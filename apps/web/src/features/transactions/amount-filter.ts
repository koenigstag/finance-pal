import type { TransactionFilters } from './queries';

// How a transaction's amount compares to the one typed, in the order the filters offer them.
// Between takes a second amount, the upper bound; both bounds are included.
export const AMOUNT_CONDITIONS = ['eq', 'gt', 'lt', 'gte', 'lte', 'between'] as const;
export type AmountCondition = (typeof AMOUNT_CONDITIONS)[number];

// Searching by an amount most often means that very amount.
export const DEFAULT_AMOUNT_CONDITION: AmountCondition = 'eq';

export const AMOUNT_CONDITION_SIGNS: Record<AmountCondition, string> = {
  eq: '=',
  gt: '>',
  lt: '<',
  gte: '≥',
  lte: '≤',
  between: '↔',
};

export interface AmountFilter {
  condition: AmountCondition;
  // Money strings ("1250.5"). amountTo only counts with between.
  amount?: string;
  amountTo?: string;
}

export type AmountBounds = Pick<TransactionFilters, 'amountMin' | 'amountAbove' | 'amountMax' | 'amountBelow'>;

export function readAmountCondition(value: string | null): AmountCondition {
  return AMOUNT_CONDITIONS.includes(value as AmountCondition) ? (value as AmountCondition) : DEFAULT_AMOUNT_CONDITION;
}

/** The bounds the list is asked for; none until there's an amount to compare to. */
export function amountBounds({ condition, amount, amountTo }: AmountFilter): AmountBounds {
  if (condition === 'between') {
    // Either end alone still narrows the list: from 100 up, or up to 500.
    return { ...(amount && { amountMin: amount }), ...(amountTo && { amountMax: amountTo }) };
  }
  if (!amount) {
    return {};
  }
  switch (condition) {
    case 'eq':
      return { amountMin: amount, amountMax: amount };
    case 'gt':
      return { amountAbove: amount };
    case 'lt':
      return { amountBelow: amount };
    case 'gte':
      return { amountMin: amount };
    case 'lte':
      return { amountMax: amount };
  }
}

export function filtersByAmount(filter: AmountFilter): boolean {
  return Object.keys(amountBounds(filter)).length > 0;
}
