import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import { errorSchema } from '../common/error.schema.js';
import { assignableMemberRoleSchema } from './groups.contract.js';

const c = initContract();

// How long a new link works, in days: the choices the app offers.
export const INVITE_LIFETIME_DAYS = [1, 7, 30] as const;

export const groupInviteSchema = z.object({
  id: z.string().uuid(),
  role: assignableMemberRoleSchema,
  // How many people may join through it; null for anyone who has it until it expires.
  maxUses: z.number().int().positive().nullable(),
  uses: z.number().int().nonnegative(),
  expiresAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  createdBy: z.string().uuid(),
});

export const createGroupInviteBodySchema = z.object({
  role: assignableMemberRoleSchema,
  expiresInDays: z.number().int().min(1).max(30),
  maxUses: z.number().int().min(1).max(100).nullable(),
});

// The token as it appears in the link: 32 random bytes, base64url.
const inviteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/);

export const invitePreviewSchema = z.object({
  groupId: z.string().uuid(),
  groupName: z.string(),
  role: assignableMemberRoleSchema,
  // As the inviter calls themselves; null when they haven't set a name.
  inviterName: z.string().nullable(),
  expiresAt: z.string().datetime(),
});

export const invitesContract = c.router(
  {
    list: {
      method: 'GET',
      path: '/groups/:groupId/invites',
      pathParams: z.object({ groupId: z.string().uuid() }),
      responses: { 200: z.array(groupInviteSchema), 403: errorSchema, 404: errorSchema },
      summary: "A group's invite links that still work (owner/admin only)",
    },
    create: {
      method: 'POST',
      path: '/groups/:groupId/invites',
      pathParams: z.object({ groupId: z.string().uuid() }),
      body: createGroupInviteBodySchema,
      responses: {
        // The token is in the response this once: only its hash is kept.
        201: z.object({ invite: groupInviteSchema, token: inviteTokenSchema }),
        403: errorSchema,
        404: errorSchema,
      },
      summary: 'Make an invite link (owner/admin only)',
    },
    revoke: {
      method: 'DELETE',
      path: '/groups/:groupId/invites/:inviteId',
      pathParams: z.object({ groupId: z.string().uuid(), inviteId: z.string().uuid() }),
      responses: { 200: z.object({ id: z.string().uuid() }), 403: errorSchema, 404: errorSchema },
      summary: 'Take an invite link back, so it no longer works (owner/admin only)',
    },
    preview: {
      method: 'GET',
      path: '/invites/:token',
      pathParams: z.object({ token: inviteTokenSchema }),
      responses: { 200: invitePreviewSchema, 404: errorSchema },
      summary: 'What an invite link invites to. Needs no sign-in: the link is the permission',
    },
    accept: {
      method: 'POST',
      path: '/invites/:token/accept',
      pathParams: z.object({ token: inviteTokenSchema }),
      body: z.object({}),
      responses: {
        // joined is false for someone who was in the group already: their role stays as it was.
        200: z.object({ groupId: z.string().uuid(), joined: z.boolean() }),
        404: errorSchema,
      },
      summary: 'Join the group an invite link is for',
    },
  },
  { pathPrefix: '/api' },
);
