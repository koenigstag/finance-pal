import type { QueryKey } from '@tanstack/react-query';
import type { RealtimeEvent } from '@ft/shared-contracts';
import { queryKeys, startsWith } from '@/lib/query-keys';

/**
 * What a change makes stale: every query under one of the `refresh` prefixes, except those under
 * one of the `skip` prefixes.
 */
export interface Invalidation {
  refresh: QueryKey[];
  skip: QueryKey[];
}

/** Whether an invalidation reaches the query with this key. */
export function reaches({ refresh, skip }: Invalidation, queryKey: QueryKey): boolean {
  return refresh.some((prefix) => startsWith(queryKey, prefix)) && !skip.some((prefix) => startsWith(queryKey, prefix));
}

/** Several invalidations as one: what any of them refreshes, less what any of them skips. */
export function mergeInvalidations(invalidations: Invalidation[]): Invalidation {
  return {
    refresh: invalidations.flatMap((invalidation) => invalidation.refresh),
    skip: invalidations.flatMap((invalidation) => invalidation.skip),
  };
}

/**
 * The cached answers a `ledger:changed` event may have changed. The event only names what
 * changed, so this refetches what the same change invalidates when it's made in this tab (see the
 * features' queries.ts), plus whatever else the one event stands in for.
 */
export function invalidationFor({ resourceType, resourceId, action, groupId }: RealtimeEvent): Invalidation {
  switch (resourceType) {
    case 'Transaction':
      // Money moved: the list, and the balances (and usage counts) under accounts. A planned
      // occurrence skipped or moved also changes when its series next produces one. The budget is
      // measured against the same money, and the overview charts it.
      return refresh(
        queryKeys.transactions(groupId),
        queryKeys.accounts(groupId),
        queryKeys.recurringRules(groupId),
        queryKeys.budgets(groupId),
        queryKeys.overview(groupId),
      );
    case 'RecurringRule':
      // The rules themselves, and whatever occurrences one added or dropped: one event for them all.
      return refresh(
        queryKeys.transactions(groupId),
        queryKeys.accounts(groupId),
        queryKeys.recurringRules(groupId),
        queryKeys.budgets(groupId),
        queryKeys.overview(groupId),
      );
    case 'Account':
      // A deleted account takes its transactions and recurring rules with it, and its transfers out
      // of other accounts' balances; any other change to one stays among the accounts — and the
      // budget, which drops an account turned regular and follows one's currency, and the overview,
      // which counts transfers by whether an account is a debt. A reorder only changes where the
      // lists put them, and the budget orders its lines by the accounts it reads from that list.
      if (action === 'deleted') {
        return afterDelete(groupId, queryKeys.accountUsage(groupId, resourceId));
      }
      return action === 'reordered'
        ? refresh(queryKeys.accounts(groupId))
        : refresh(queryKeys.accounts(groupId), queryKeys.budgets(groupId), queryKeys.overview(groupId));
    case 'AccountTarget':
      // Nothing caches targets yet; they would sit with their account.
      return refresh(queryKeys.accounts(groupId));
    case 'Category':
      if (action === 'deleted') {
        // Its transactions and recurring rules lost it.
        return afterDelete(groupId, queryKeys.categoryUsage(groupId, resourceId));
      }
      // An update may have moved it under another parent, which re-files its transactions and
      // drops its budget lines; a reorder only changes where the list puts them.
      return action === 'updated'
        ? refresh(
            queryKeys.categories(groupId),
            queryKeys.transactions(groupId),
            queryKeys.budgets(groupId),
            queryKeys.overview(groupId),
          )
        : refresh(queryKeys.categories(groupId));
    case 'CategoryRule':
      // Only the rules list: what a rule filed stays where it is.
      return refresh(queryKeys.categoryRules(groupId));
    case 'Budget':
      // Only the budget's lines; what they're measured against hasn't moved.
      return refresh(queryKeys.budgets(groupId));
    case 'Tag':
      // No list of tags is cached yet. Transactions carry tag ids, and a deleted tag drops out of them.
      return action === 'deleted' ? refresh(queryKeys.transactions(groupId)) : refresh();
    case 'Group':
      // The groups list carries the name, the archived state and the caller's role. A deleted
      // group's own queries are left alone: refetching them could only 404, and its pages close
      // once the list no longer has it.
      return action === 'deleted'
        ? { refresh: [queryKeys.groups], skip: [queryKeys.group(groupId)] }
        : refresh(queryKeys.groups);
    case 'GroupMember':
      // The groups list carries the caller's own role, and gains a group they were just added to.
      // Someone joining through a link uses it, and a used-up link leaves the list of links.
      return refresh(queryKeys.members(groupId), queryKeys.groups, queryKeys.invites(groupId));
    case 'MonobankConnection':
      // Only the connections: an account it made comes as an Account event, what it records as
      // Transaction events.
      return refresh(queryKeys.monobank(groupId));
  }
}

function refresh(...prefixes: QueryKey[]): Invalidation {
  return { refresh: prefixes, skip: [] };
}

// As invalidateGroupAfterDelete does in the tab that deleted: all of the group, except the deleted
// item's usage query, which a confirmation dialog may still be showing — refetching it would 404.
function afterDelete(groupId: string, deletedUsageKey: QueryKey): Invalidation {
  return { refresh: [queryKeys.group(groupId)], skip: [deletedUsageKey] };
}
