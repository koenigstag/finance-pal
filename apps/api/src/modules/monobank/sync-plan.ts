import { STATEMENT_MAX_SECONDS, STATEMENT_PAGE_LIMIT } from './monobank-api';

// Which part of which statement to read next, and how far an account has been read once it has.
// Monobank answers one statement request a minute per token, so each step reads one window of one
// account; the scheduler takes the next step a minute later.
//
// Everything from an account's synced_from to its synced_until has been read, except a gap a page
// cut short at 500 lines may have left. From there:
// - **forward**: from a little before synced_until up to now, when there may be news — the balance
//   changed, someone pressed Sync now, or an hour has gone by. The few days before are read again,
//   and back to the oldest hold, so a hold that settles or is cancelled is seen — but never before
//   synced_from, so an account linked today doesn't take in the days before;
// - **gap**: what a cut-short page left out;
// - **history**: back from synced_from, a month at a time, to where its history is to start.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// A window as long as monobank allows, less a minute for the two clocks to disagree.
export const WINDOW_MS = STATEMENT_MAX_SECONDS * SECOND - MINUTE;
// How much before synced_until a forward read starts: what's still settling.
export const OVERLAP_MS = 3 * DAY;
// How long an account goes without being read when its balance hasn't moved: what moves money
// both ways and back in between still shows up within the hour.
export const QUIET_READ_MS = HOUR;
// How far back an account made by the sync is read: a month, as Sure does.
export const HISTORY_MS = 31 * DAY;

export interface AccountProgress {
  id: string;
  // Own money now, as the bank's list of accounts last said.
  balance: number;
  historyFrom: Date | null;
  syncedFrom: Date | null;
  syncedUntil: Date | null;
  gapFrom: Date | null;
  gapTo: Date | null;
  // The balance when it was last read up to now.
  readBalance: number | null;
  // The oldest line read that is still a hold.
  oldestHold: Date | null;
}

export type ReadKind = 'first' | 'forward' | 'gap' | 'history';

export interface PlannedRead {
  accountId: string;
  kind: ReadKind;
  from: Date;
  to: Date;
}

/**
 * The read to make next among a connection's synced accounts, or null when none is due. News comes
 * first — an account never read, then one whose forward read is due, the longest-waiting first —
 * then the gaps, then history.
 */
export function nextRead(accounts: readonly AccountProgress[], now: Date, requestedAt: Date | null): PlannedRead | null {
  const fresh = accounts.find((account) => account.syncedUntil === null);
  if (fresh) {
    const from = new Date(Math.max((fresh.historyFrom ?? now).getTime(), now.getTime() - WINDOW_MS));
    return { accountId: fresh.id, kind: 'first', from: from > now ? now : from, to: now };
  }

  const due = accounts
    .filter((account) => forwardDue(account, now, requestedAt))
    .sort((a, b) => (a.syncedUntil as Date).getTime() - (b.syncedUntil as Date).getTime());
  if (due.length > 0) {
    return forwardRead(due[0], now);
  }

  const gapped = accounts.find((account) => account.gapFrom !== null && account.gapTo !== null);
  if (gapped) {
    const gapTo = gapped.gapTo as Date;
    const from = new Date(Math.max((gapped.gapFrom as Date).getTime(), gapTo.getTime() - WINDOW_MS));
    return { accountId: gapped.id, kind: 'gap', from, to: gapTo };
  }

  const behind = accounts.find(
    (account) => account.historyFrom !== null && account.syncedFrom !== null && account.syncedFrom > account.historyFrom,
  );
  if (behind) {
    const to = behind.syncedFrom as Date;
    const from = new Date(Math.max((behind.historyFrom as Date).getTime(), to.getTime() - WINDOW_MS));
    return { accountId: behind.id, kind: 'history', from, to };
  }
  return null;
}

function forwardDue(account: AccountProgress, now: Date, requestedAt: Date | null): boolean {
  const until = account.syncedUntil as Date;
  return (
    (requestedAt !== null && until < requestedAt) ||
    account.readBalance !== account.balance ||
    now.getTime() - until.getTime() >= QUIET_READ_MS
  );
}

function forwardRead(account: AccountProgress, now: Date): PlannedRead {
  const until = (account.syncedUntil as Date).getTime();
  // Never before what has been read: what's older is history the account isn't to have, as for an
  // account linked today, or history's to read.
  const floor = account.syncedFrom?.getTime() ?? until;
  // Down for longer than a window: catch up a window at a time, oldest first.
  if (now.getTime() - until > WINDOW_MS - OVERLAP_MS) {
    const from = Math.max(until - OVERLAP_MS, floor);
    return { accountId: account.id, kind: 'forward', from: new Date(from), to: new Date(Math.min(from + WINDOW_MS, now.getTime())) };
  }
  const start = Math.max(Math.min(until - OVERLAP_MS, account.oldestHold?.getTime() ?? Infinity), floor);
  return { accountId: account.id, kind: 'forward', from: new Date(Math.max(start, now.getTime() - WINDOW_MS)), to: now };
}

/** What a page of a statement says about the window it was read for. */
export interface PageShape {
  // As many lines as monobank gives at once: the oldest of the window may not be among them.
  truncated: boolean;
  // The oldest line's time; null for an empty page.
  oldest: Date | null;
}

export function pageShape(times: readonly Date[]): PageShape {
  const oldest = times.length === 0 ? null : new Date(Math.min(...times.map((time) => time.getTime())));
  return { truncated: times.length >= STATEMENT_PAGE_LIMIT, oldest };
}

/**
 * The stretch a page answered for in full: its whole window, or for a page cut short, from just
 * after its oldest line, since more lines from that same second may be missing.
 */
export function coveredRange(read: PlannedRead, page: PageShape): { after: Date; until: Date } {
  if (page.truncated && page.oldest) {
    return { after: page.oldest, until: read.to };
  }
  return { after: new Date(read.from.getTime() - 1), until: read.to };
}

export type ProgressUpdate = Partial<
  Pick<AccountProgress, 'syncedFrom' | 'syncedUntil' | 'gapFrom' | 'gapTo' | 'readBalance'>
>;

/** How far an account has been read once `read` has been. */
export function progressAfter(account: AccountProgress, read: PlannedRead, page: PageShape, now: Date): ProgressUpdate {
  // A cut-short page read from its oldest line on; what's older is still to read. Never the same
  // second again, should a whole page be one second's lines.
  const readFrom =
    page.truncated && page.oldest ? new Date(Math.min(page.oldest.getTime(), read.to.getTime() - SECOND)) : read.from;
  const reachedNow = read.to.getTime() >= now.getTime();

  switch (read.kind) {
    case 'first':
      return { syncedFrom: readFrom, syncedUntil: read.to, readBalance: account.balance };
    case 'forward': {
      const update: ProgressUpdate = { syncedUntil: read.to };
      if (reachedNow) {
        update.readBalance = account.balance;
      }
      if (readFrom > read.from) {
        update.gapFrom = account.gapFrom && account.gapFrom < read.from ? account.gapFrom : read.from;
        update.gapTo = account.gapTo && account.gapTo > readFrom ? account.gapTo : readFrom;
      }
      return update;
    }
    case 'gap':
      if (readFrom > read.from) {
        return { gapTo: readFrom };
      }
      return account.gapFrom && account.gapFrom < read.from ? { gapTo: read.from } : { gapFrom: null, gapTo: null };
    case 'history':
      return { syncedFrom: readFrom };
  }
}
