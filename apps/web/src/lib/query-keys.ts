import type { QueryClient, QueryKey } from '@tanstack/react-query';

// One place for every cache key, so invalidation after a mutation (or a realtime event) can't
// miss a query that was keyed slightly differently somewhere else.
//
// Group data lives under ['group', groupId, ...]: dropping a whole group's cache (or one
// resource in it) is a prefix match, and it can't collide with the groups list under ['groups'].
export const queryKeys = {
  profile: ['profile'] as const,
  onboardingStatus: ['onboarding', 'status'] as const,
  currencies: ['currencies'] as const,
  exchangeRates: ['exchange-rates'] as const,
  groups: ['groups'] as const,
  group: (groupId: string) => ['group', groupId] as const,
  members: (groupId: string) => ['group', groupId, 'members'] as const,
  invites: (groupId: string) => ['group', groupId, 'invites'] as const,
  accounts: (groupId: string) => ['group', groupId, 'accounts'] as const,
  allAccounts: (groupId: string) => ['group', groupId, 'accounts', 'all'] as const,
  accountUsage: (groupId: string, accountId: string) => ['group', groupId, 'accounts', accountId, 'usage'] as const,
  categories: (groupId: string) => ['group', groupId, 'categories'] as const,
  allCategories: (groupId: string) => ['group', groupId, 'categories', 'all'] as const,
  categoryUsage: (groupId: string, categoryId: string) =>
    ['group', groupId, 'categories', categoryId, 'usage'] as const,
  transactions: (groupId: string) => ['group', groupId, 'transactions'] as const,
  apiKeys: (groupId: string) => ['group', groupId, 'api-keys'] as const,
  scheduledNotifications: (groupId: string) => ['group', groupId, 'scheduled-notifications'] as const,
  categoryRules: (groupId: string) => ['group', groupId, 'category-rules'] as const,
  monobank: (groupId: string) => ['group', groupId, 'monobank'] as const,
  recurringRules: (groupId: string) => ['group', groupId, 'recurring-rules'] as const,
  // A month's lines and what they're measured against, kept under one prefix: a transaction moves
  // the totals, and refreshing the lines alongside costs next to nothing.
  budgets: (groupId: string) => ['group', groupId, 'budgets'] as const,
  budgetLines: (groupId: string, month: string) => ['group', groupId, 'budgets', month, 'lines'] as const,
  budgetTotals: (groupId: string, month: string) => ['group', groupId, 'budgets', month, 'totals'] as const,
  // The months a budget can be copied from.
  budgetMonths: (groupId: string) => ['group', groupId, 'budgets', 'months'] as const,
  // What was spent and received each day of a period (by its periodKey: '2026-10', '2026', 'all'…),
  // which money moving changes as the budget's totals.
  overview: (groupId: string) => ['group', groupId, 'overview'] as const,
  overviewDays: (groupId: string, period: string) => ['group', groupId, 'overview', period, 'days'] as const,
  // Not group data: a device is registered by a person, for every group they are in.
  pushPublicKey: ['push', 'public-key'] as const,
  pushDevice: ['push', 'device'] as const,
  pushSubscriptions: ['push', 'subscriptions'] as const,
  // What an app asking to connect would get, by the request it sent: not group data either.
  oauthConsent: (request: string) => ['oauth', 'consent', request] as const,
  // What an invite link invites to, for whoever opened it: not group data, since they may not be in it.
  invitePreview: (token: string) => ['invite', token] as const,
};

export function startsWith(key: QueryKey, prefix: QueryKey): boolean {
  return prefix.every((part, index) => key[index] === part);
}

/**
 * Refetches everything cached for a group after a delete that cascades through it, except the
 * deleted item's own usage query: the confirmation dialog still shows it while closing, and
 * refetching a deleted item would only 404 and flash an error there.
 */
export function invalidateGroupAfterDelete(queryClient: QueryClient, groupId: string, deletedUsageKey: QueryKey) {
  return queryClient.invalidateQueries({
    queryKey: queryKeys.group(groupId),
    predicate: (query) => !startsWith(query.queryKey, deletedUsageKey),
  });
}
