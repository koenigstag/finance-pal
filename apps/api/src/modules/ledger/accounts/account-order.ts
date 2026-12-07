// Enough of an account to place it: where it sits now.
export interface OrderedAccount {
  id: string;
  sortOrder: number;
}

export interface SortOrderChange {
  id: string;
  sortOrder: number;
}

/**
 * Where each account lands when the list is given back in the order it should appear: its place
 * in that list, counted from 0.
 *
 * One numbering for every kind of account: the lists show them in a section per kind, each in the
 * order the numbers give, so a single count serves every section at once. Only the accounts whose
 * number changes come back, so nudging one row writes as few rows as the move takes.
 */
export function sortOrderChanges(ordered: readonly OrderedAccount[]): SortOrderChange[] {
  return ordered.flatMap((account, sortOrder) => (account.sortOrder === sortOrder ? [] : [{ id: account.id, sortOrder }]));
}
