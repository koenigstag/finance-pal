import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import { errorSchema } from '../common/error.schema.js';

const c = initContract();

/**
 * Monobank sync. A member who may record money connects their monobank to a group with the
 * personal token from api.monobank.ua, and chooses, for each card and jar it sees, an account of
 * the group to sync into, a new account, or none. From then on the API reads their statements a
 * few times an hour and records what it finds there as that member.
 *
 * - A new account gets the last month's history, and an opening balance that makes its balance
 *   the bank's. An existing one is synced from the moment it's chosen: its history is in the app.
 * - A planned payment, or one someone entered as they paid, takes the payment rather than it being
 *   recorded twice, as with bank notifications.
 * - A move between two synced accounts is one transfer.
 * - The category comes from the group's category rules, then from what the same shop was filed
 *   under before, then from the kind of shop.
 *
 * Everyone in the group sees what's connected and to which accounts; whoever connected it, and the
 * group's owners and admins, change and remove it. The token itself never comes back.
 */

export const MONOBANK_CONNECTION_STATUSES = ['active', 'token_invalid', 'failing'] as const;
export type MonobankConnectionStatus = (typeof MONOBANK_CONNECTION_STATUSES)[number];

export const monobankAccountSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(['card', 'jar']),
  // "Black ·1234", or the jar's title.
  name: z.string(),
  // ISO 4217 ("UAH"); null for a currency the app doesn't know, which can't be synced.
  currency: z.string().nullable(),
  // Own money, as the bank last said: less the credit limit, so negative for a card in debt.
  balance: z.string(),
  // The account of the group it's synced into; null while it isn't.
  accountId: z.string().uuid().nullable(),
  // The account was made for it, with the last month's history.
  createdAccount: z.boolean(),
  // Gone from the bank: the card closed, or the jar broken.
  closed: z.boolean(),
  // Read from when, and up to when. Null until the first read.
  syncedFrom: z.string().datetime().nullable(),
  syncedUntil: z.string().datetime().nullable(),
  // How far back it's to be read.
  historyFrom: z.string().datetime().nullable(),
});

export const monobankConnectionSchema = z.object({
  id: z.string().uuid(),
  groupId: z.string().uuid(),
  // Who connected it, and is recorded as the one who added what it brings in.
  userId: z.string().uuid(),
  // The name on the monobank account.
  clientName: z.string(),
  // active: syncing. token_invalid: monobank refuses the token; a new one is needed.
  // failing: something else went wrong, said in lastError; it's tried again.
  status: z.enum(MONOBANK_CONNECTION_STATUSES),
  lastError: z.string().nullable(),
  syncRequestedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  accounts: z.array(monobankAccountSchema),
});

export const monobankOverviewSchema = z.object({
  // Whether this server can keep bank tokens (BANK_TOKEN_KEY is set). Without it, nobody connects.
  available: z.boolean(),
  connections: z.array(monobankConnectionSchema),
});

// As monobank issues them: letters, digits, - and _, some forty characters.
export const monobankTokenSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{20,100}$/, 'This doesn\'t look like a monobank token');

export const monobankLinkSchema = z.discriminatedUnion('kind', [
  // Not synced.
  z.object({ kind: z.literal('none') }),
  // Into a new account, made for it, with the last month's history.
  z.object({ kind: z.literal('new') }),
  // Into an account of the group, in the same currency, from now on.
  z.object({ kind: z.literal('account'), accountId: z.string().uuid() }),
]);
export type MonobankLink = z.infer<typeof monobankLinkSchema>;

const groupPathParams = z.object({ groupId: z.string().uuid() });
const connectionPathParams = z.object({ groupId: z.string().uuid(), connectionId: z.string().uuid() });

export const monobankContract = c.router(
  {
    list: {
      method: 'GET',
      path: '/groups/:groupId/monobank',
      pathParams: groupPathParams,
      responses: { 200: monobankOverviewSchema, 404: errorSchema },
      summary: "The group's monobank connections, and whether this server can make one",
    },
    connect: {
      method: 'POST',
      path: '/groups/:groupId/monobank',
      pathParams: groupPathParams,
      body: z.object({ token: monobankTokenSchema }),
      responses: {
        201: monobankConnectionSchema,
        400: errorSchema,
        403: errorSchema,
        404: errorSchema,
        // That monobank is connected to the group already.
        409: errorSchema,
        // Monobank didn't answer, or asks to wait a minute.
        502: errorSchema,
        // This server keeps no bank tokens.
        503: errorSchema,
      },
      summary: 'Connect monobank with a personal token; its cards and jars come back, none synced yet',
    },
    link: {
      method: 'PATCH',
      path: '/groups/:groupId/monobank/:connectionId',
      pathParams: connectionPathParams,
      body: z.object({
        accounts: z.array(z.object({ id: z.string().uuid(), link: monobankLinkSchema })).min(1),
      }),
      responses: { 200: monobankConnectionSchema, 400: errorSchema, 403: errorSchema, 404: errorSchema },
      summary: 'Choose where each card and jar is synced; changing it starts that one afresh',
    },
    sync: {
      method: 'POST',
      path: '/groups/:groupId/monobank/:connectionId/sync',
      pathParams: connectionPathParams,
      body: z.object({}),
      responses: { 202: monobankConnectionSchema, 403: errorSchema, 404: errorSchema },
      summary: 'Read every synced card and jar again soon, a minute apart as monobank allows',
    },
    replaceToken: {
      method: 'PUT',
      path: '/groups/:groupId/monobank/:connectionId/token',
      pathParams: connectionPathParams,
      body: z.object({ token: monobankTokenSchema }),
      responses: {
        200: monobankConnectionSchema,
        400: errorSchema,
        403: errorSchema,
        404: errorSchema,
        502: errorSchema,
        503: errorSchema,
      },
      summary: "A new token for the same monobank, after the old one stopped working",
    },
    remove: {
      method: 'DELETE',
      path: '/groups/:groupId/monobank/:connectionId',
      pathParams: connectionPathParams,
      responses: { 200: monobankConnectionSchema, 403: errorSchema, 404: errorSchema },
      summary: 'Disconnect monobank and forget its token; what it recorded stays',
    },
  },
  { pathPrefix: '/api' },
);
