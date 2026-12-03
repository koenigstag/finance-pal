import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { createGroupInviteBodySchema } from '@ft/shared-contracts';
import { api, unwrap } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';

export function useInvites(groupId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.invites(groupId),
    queryFn: () => unwrap(api.invites.list({ params: { groupId } }), 200),
    enabled,
  });
}

export type Invite = NonNullable<ReturnType<typeof useInvites>['data']>[number];

export function useCreateInvite(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: z.infer<typeof createGroupInviteBodySchema>) =>
      unwrap(api.invites.create({ params: { groupId }, body }), 201),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.invites(groupId) }),
  });
}

export function useRevokeInvite(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (inviteId: string) => unwrap(api.invites.revoke({ params: { groupId, inviteId } }), 200),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.invites(groupId) }),
  });
}

export function useInvitePreview(token: string) {
  return useQuery({
    queryKey: queryKeys.invitePreview(token),
    queryFn: () => unwrap(api.invites.preview({ params: { token } }), 200),
    // A link that doesn't work won't start working on a second try.
    retry: false,
  });
}

export function useAcceptInvite(token: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => unwrap(api.invites.accept({ params: { token }, body: {} }), 200),
    // The group joins the list before the page moves into it.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.groups }),
  });
}
