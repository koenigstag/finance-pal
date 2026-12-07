import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ClientInferRequest, ClientInferResponseBody } from '@ts-rest/core';
import type { accountsContract } from '@ft/shared-contracts';
import { api, unwrap } from '@/lib/api/client';
import { invalidateGroupAfterDelete, queryKeys } from '@/lib/query-keys';

export type Account = ClientInferResponseBody<typeof accountsContract.get, 200>;
export type CreateAccountBody = ClientInferRequest<typeof accountsContract.create>['body'];
export type UpdateAccountBody = ClientInferRequest<typeof accountsContract.update>['body'];

// Where each kind of account sits when they are offered in sections: what there is to spend with,
// then what is put aside, then what is owed — the order the accounts page reads in. A record of
// every kind rather than a list of some, so a kind added to the contract has to be given a place
// here instead of quietly going missing from the pickers.
const GROUP_RANK = { regular: 0, savings: 1, debt: 2 } as const satisfies Record<Account['type'], number>;

export interface AccountGroup {
  // Names the section: accounts.groups.<type>.
  type: Account['type'];
  accounts: Account[];
}

/**
 * The accounts under the sections a picker offers them in, sections with nothing in them left out
 * and the order the accounts came in kept within each.
 *
 * Archived ones are never among them, however the list was fetched: nothing new is recorded on an
 * account that has been put away.
 *
 * Debts come last. A debt account is money owed to or by someone rather than money to spend with,
 * so it is seldom the account a transfer is headed for, and a handful of them among the rest push
 * the accounts that usually are down out of reach.
 */
export function accountGroups(accounts: Account[]): AccountGroup[] {
  const live = accounts.filter((account) => !account.archived);
  return (Object.keys(GROUP_RANK) as Account['type'][])
    .sort((a, b) => GROUP_RANK[a] - GROUP_RANK[b])
    .map((type) => ({ type, accounts: live.filter((account) => account.type === type) }))
    .filter((group) => group.accounts.length > 0);
}

/**
 * The group's accounts. Archived ones are left out unless asked for — they belong in the past, not
 * in a picker — and are cached apart, so a screen that wants them doesn't push them at the rest.
 */
export function useAccounts(groupId: string, includeArchived = false) {
  return useQuery({
    queryKey: includeArchived ? queryKeys.allAccounts(groupId) : queryKeys.accounts(groupId),
    queryFn: () => unwrap(api.accounts.list({ params: { groupId }, query: { includeArchived: includeArchived ? 'true' : undefined } }), 200),
  });
}

export function useAccountUsage(groupId: string, accountId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.accountUsage(groupId, accountId),
    queryFn: () => unwrap(api.accounts.usage({ params: { groupId, accountId } }), 200),
    enabled,
    // Counted fresh for every confirmation: a stale count is exactly what it must not show.
    staleTime: 0,
    gcTime: 0,
  });
}

export function useDeleteAccount(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (accountId: string) => unwrap(api.accounts.remove({ params: { groupId, accountId } }), 200),
    // Its transactions and recurring rules went with it, and other accounts' balances changed
    // with the transfers: everything cached for the group is suspect.
    onSuccess: (_, accountId) =>
      invalidateGroupAfterDelete(queryClient, groupId, queryKeys.accountUsage(groupId, accountId)),
  });
}

export function useSaveAccount(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ accountId, body }: { accountId?: string; body: CreateAccountBody }) =>
      accountId
        ? unwrap(api.accounts.update({ params: { groupId, accountId }, body }), 200)
        : unwrap(api.accounts.create({ params: { groupId }, body }), 201),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.accounts(groupId) }),
  });
}

/**
 * Saves the order the accounts are to appear in: the ids of all of them that are on show, in that
 * order. Only where they sit changes, so nothing recorded on them is stale — but both cached lists
 * are, the live one the pickers read and the accounts page's, so the prefix is what's invalidated.
 */
export function useReorderAccounts(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (accountIds: string[]) => unwrap(api.accounts.reorder({ params: { groupId }, body: { accountIds } }), 200),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.accounts(groupId) }),
  });
}

/**
 * Puts an account away, or brings it back. Archiving keeps everything recorded on the account and
 * only takes it out of the default listings, the pickers and the total balance, so the two
 * directions are one mutation with a flag rather than two hooks.
 *
 * Invalidating the accounts prefix covers both cached lists — the live one the pickers read and the
 * one the accounts page reads, which includes archived accounts — since either changes shape here.
 */
export function useSetAccountArchived(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ accountId, archived }: { accountId: string; archived: boolean }) =>
      archived
        ? unwrap(api.accounts.archive({ params: { groupId, accountId }, body: {} }), 200)
        : unwrap(api.accounts.restore({ params: { groupId, accountId }, body: {} }), 200),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.accounts(groupId) }),
  });
}
