import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ClientInferResponseBody } from '@ts-rest/core';
import type { MonobankLink, monobankContract } from '@ft/shared-contracts';
import { api, unwrap } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';

export type MonobankOverview = ClientInferResponseBody<typeof monobankContract.list, 200>;
export type MonobankConnection = MonobankOverview['connections'][number];
export type MonobankAccount = MonobankConnection['accounts'][number];

/** The group's monobank connections, and whether this server can make one. */
export function useMonobank(groupId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.monobank(groupId),
    queryFn: () => unwrap(api.monobank.list({ params: { groupId } }), 200),
    enabled,
  });
}

// Linking can make accounts, and a connection change shows in the accounts list's labels.
function useRefresh(groupId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.monobank(groupId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts(groupId) }),
    ]);
}

export function useConnectMonobank(groupId: string) {
  const refresh = useRefresh(groupId);
  return useMutation({
    mutationFn: (token: string) => unwrap(api.monobank.connect({ params: { groupId }, body: { token } }), 201),
    onSuccess: refresh,
  });
}

export function useLinkMonobank(groupId: string) {
  const refresh = useRefresh(groupId);
  return useMutation({
    mutationFn: ({ connectionId, accounts }: { connectionId: string; accounts: { id: string; link: MonobankLink }[] }) =>
      unwrap(api.monobank.link({ params: { groupId, connectionId }, body: { accounts } }), 200),
    onSuccess: refresh,
  });
}

export function useSyncMonobank(groupId: string) {
  const refresh = useRefresh(groupId);
  return useMutation({
    mutationFn: (connectionId: string) => unwrap(api.monobank.sync({ params: { groupId, connectionId }, body: {} }), 202),
    onSuccess: refresh,
  });
}

export function useReplaceMonobankToken(groupId: string) {
  const refresh = useRefresh(groupId);
  return useMutation({
    mutationFn: ({ connectionId, token }: { connectionId: string; token: string }) =>
      unwrap(api.monobank.replaceToken({ params: { groupId, connectionId }, body: { token } }), 200),
    onSuccess: refresh,
  });
}

export function useDisconnectMonobank(groupId: string) {
  const refresh = useRefresh(groupId);
  return useMutation({
    mutationFn: (connectionId: string) => unwrap(api.monobank.remove({ params: { groupId, connectionId } }), 200),
    onSuccess: refresh,
  });
}

/** Where a card or jar is synced, as the form's choice: nowhere, a new account, or an account's id. */
export type LinkChoice = 'none' | 'new' | string;

export function choiceOf(account: MonobankAccount): LinkChoice {
  return account.accountId ?? 'none';
}

export function linkOf(choice: LinkChoice): MonobankLink {
  return choice === 'none' || choice === 'new' ? { kind: choice } : { kind: 'account', accountId: choice };
}
