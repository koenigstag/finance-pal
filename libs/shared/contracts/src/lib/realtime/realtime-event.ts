import { z } from 'zod';

// Not a ts-rest contract — this travels over a Socket.io event, not HTTP. Lives here anyway so
// the future PWA imports the same shape instead of hand-rolling a matching one.
export const LEDGER_CHANGED_EVENT = 'ledger:changed';

export const REALTIME_RESOURCE_TYPES = [
  // A deleted account takes its transactions and recurring rules with it, and is still announced
  // as a single Account event — a client should refresh transactions and rules on it too.
  'Account',
  'AccountTarget',
  'Category',
  // Changes only the rules list: what a rule filed stays where it is.
  'CategoryRule',
  'Tag',
  'Transaction',
  // One event per rule change, not one per occurrence it materialized — a client should refresh
  // rules, transactions and account balances together when it sees this.
  'RecurringRule',
  // Changes only the budget lines. What the budget is measured against changes with transactions,
  // so a client showing a budget refreshes its totals on Transaction events too.
  'Budget',
  'Group',
  'GroupMember',
  // A bank connection: its status, its cards and jars, and how far they've been read. What a sync
  // records comes as Transaction events of its own.
  'MonobankConnection',
] as const;
export type RealtimeResourceType = (typeof REALTIME_RESOURCE_TYPES)[number];

// 'reordered' is its own action rather than an update: it only changes where things sit in a
// list, so a client refreshes that list and nothing else. One event stands for the whole reorder,
// naming any one of the categories that moved.
export const REALTIME_ACTIONS = ['created', 'updated', 'deleted', 'archived', 'restored', 'reordered'] as const;
export type RealtimeAction = (typeof REALTIME_ACTIONS)[number];

// Deliberately a minimal invalidation signal, not the changed row itself: the client refetches
// over the existing REST + RLS path rather than trusting a resource payload pushed over the
// socket. Keeps this contract small and gives RLS exactly one enforcement point to reason about.
export const realtimeEventSchema = z.object({
  resourceType: z.enum(REALTIME_RESOURCE_TYPES),
  resourceId: z.string().uuid(),
  action: z.enum(REALTIME_ACTIONS),
  groupId: z.string().uuid(),
});
export type RealtimeEvent = z.infer<typeof realtimeEventSchema>;
