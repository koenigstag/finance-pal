import {
  coveredRange,
  HISTORY_MS,
  nextRead,
  OVERLAP_MS,
  pageShape,
  progressAfter,
  QUIET_READ_MS,
  WINDOW_MS,
  type AccountProgress,
  type PlannedRead,
} from './sync-plan';

const now = new Date('2026-12-05T12:00:00.000Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ago = (ms: number) => new Date(now.getTime() - ms);

function account(id: string, overrides: Partial<AccountProgress> = {}): AccountProgress {
  return {
    id,
    balance: 1000,
    historyFrom: ago(HISTORY_MS),
    syncedFrom: ago(HISTORY_MS),
    syncedUntil: ago(10 * MINUTE),
    gapFrom: null,
    gapTo: null,
    readBalance: 1000,
    oldestHold: null,
    ...overrides,
  };
}

describe('nextRead', () => {
  it('reads an account never read first, as far back as its history goes', () => {
    const read = nextRead([account('a'), account('b', { syncedUntil: null, syncedFrom: null })], now, null);
    expect(read).toEqual({ accountId: 'b', kind: 'first', from: ago(HISTORY_MS), to: now });
  });

  it('reads a linked account from the moment it was linked', () => {
    const linkedAt = ago(MINUTE);
    const read = nextRead([account('a', { syncedUntil: null, syncedFrom: null, historyFrom: linkedAt })], now, null);
    expect(read).toEqual({ accountId: 'a', kind: 'first', from: linkedAt, to: now });
  });

  it('never asks for more than a window at once', () => {
    const read = nextRead([account('a', { syncedUntil: null, syncedFrom: null, historyFrom: ago(90 * DAY) })], now, null);
    expect(read?.from).toEqual(ago(WINDOW_MS));
  });

  it('has nothing to read while balances stand still and nothing is asked', () => {
    expect(nextRead([account('a'), account('b')], now, null)).toBeNull();
  });

  it('reads forward when the balance moved, from a few days back', () => {
    const read = nextRead([account('a'), account('b', { balance: 900 })], now, null);
    expect(read).toEqual({ accountId: 'b', kind: 'forward', from: ago(10 * MINUTE + OVERLAP_MS), to: now });
  });

  it('reads back to the oldest hold still open', () => {
    const read = nextRead([account('a', { balance: 900, oldestHold: ago(7 * DAY) })], now, null);
    expect(read?.from).toEqual(ago(7 * DAY));
  });

  it('reads forward once an hour even with no news, and on Sync now', () => {
    expect(nextRead([account('a', { syncedUntil: ago(QUIET_READ_MS) })], now, null)?.kind).toBe('forward');
    expect(nextRead([account('a')], now, ago(MINUTE))?.kind).toBe('forward');
    // Read since it was asked: done.
    expect(nextRead([account('a', { syncedUntil: ago(MINUTE) })], now, ago(2 * MINUTE))).toBeNull();
  });

  it("never reads forward into what's before the account was first read", () => {
    const linkedAt = ago(20 * MINUTE);
    const read = nextRead([account('a', { balance: 900, historyFrom: linkedAt, syncedFrom: linkedAt })], now, null);
    expect(read).toEqual({ accountId: 'a', kind: 'forward', from: linkedAt, to: now });

    const catchingUp = nextRead([account('a', { historyFrom: ago(61 * DAY), syncedFrom: ago(61 * DAY), syncedUntil: ago(60 * DAY) })], now, null);
    expect(catchingUp?.from).toEqual(ago(61 * DAY));
    expect(catchingUp?.to).toEqual(new Date(ago(61 * DAY).getTime() + WINDOW_MS));
  });

  it('reads whichever has waited longest first', () => {
    const read = nextRead(
      [account('a', { balance: 1, syncedUntil: ago(5 * MINUTE) }), account('b', { balance: 1, syncedUntil: ago(20 * MINUTE) })],
      now,
      null,
    );
    expect(read?.accountId).toBe('b');
  });

  it('catches up a window at a time after a long time down', () => {
    const until = ago(60 * DAY);
    const read = nextRead([account('a', { historyFrom: ago(90 * DAY), syncedFrom: ago(90 * DAY), syncedUntil: until })], now, null);
    expect(read?.from).toEqual(new Date(until.getTime() - OVERLAP_MS));
    expect(read?.to).toEqual(new Date(until.getTime() - OVERLAP_MS + WINDOW_MS));
  });

  it('fills a gap before going further back in history', () => {
    const gapped = account('a', { gapFrom: ago(20 * DAY), gapTo: ago(15 * DAY) });
    const behind = account('b', { syncedFrom: ago(5 * DAY) });
    expect(nextRead([behind, gapped], now, null)).toEqual({ accountId: 'a', kind: 'gap', from: ago(20 * DAY), to: ago(15 * DAY) });
    expect(nextRead([behind], now, null)).toEqual({ accountId: 'b', kind: 'history', from: ago(HISTORY_MS), to: ago(5 * DAY) });
  });
});

describe('progressAfter', () => {
  const lines = (count: number, oldest: Date) => Array.from({ length: count }, (_, i) => new Date(oldest.getTime() + i * MINUTE));

  it('marks a whole first read as read', () => {
    const read: PlannedRead = { accountId: 'a', kind: 'first', from: ago(HISTORY_MS), to: now };
    const before = account('a', { syncedFrom: null, syncedUntil: null, readBalance: null });
    expect(progressAfter(before, read, pageShape(lines(3, ago(DAY))), now)).toEqual({
      syncedFrom: ago(HISTORY_MS),
      syncedUntil: now,
      readBalance: 1000,
    });
  });

  it('leaves what a page cut short at 500 lines missed for history to read', () => {
    const read: PlannedRead = { accountId: 'a', kind: 'first', from: ago(HISTORY_MS), to: now };
    const page = pageShape(lines(500, ago(3 * DAY)));
    expect(page.truncated).toBe(true);
    expect(progressAfter(account('a'), read, page, now).syncedFrom).toEqual(ago(3 * DAY));
  });

  it('notes a gap when a forward read is cut short', () => {
    const read: PlannedRead = { accountId: 'a', kind: 'forward', from: ago(10 * DAY), to: now };
    expect(progressAfter(account('a'), read, pageShape(lines(500, ago(2 * DAY))), now)).toEqual({
      syncedUntil: now,
      readBalance: 1000,
      gapFrom: ago(10 * DAY),
      gapTo: ago(2 * DAY),
    });
  });

  it("doesn't take the balance as read while catching up", () => {
    const read: PlannedRead = { accountId: 'a', kind: 'forward', from: ago(60 * DAY), to: ago(30 * DAY) };
    expect(progressAfter(account('a'), read, pageShape([]), now)).toEqual({ syncedUntil: ago(30 * DAY) });
  });

  it('closes a gap read in full, and shrinks one that is not', () => {
    const gapped = account('a', { gapFrom: ago(20 * DAY), gapTo: ago(15 * DAY) });
    const read: PlannedRead = { accountId: 'a', kind: 'gap', from: ago(20 * DAY), to: ago(15 * DAY) };
    expect(progressAfter(gapped, read, pageShape([]), now)).toEqual({ gapFrom: null, gapTo: null });
    expect(progressAfter(gapped, read, pageShape(lines(500, ago(17 * DAY))), now)).toEqual({ gapTo: ago(17 * DAY) });
  });

  it('moves history back to where it read from', () => {
    const read: PlannedRead = { accountId: 'a', kind: 'history', from: ago(40 * DAY), to: ago(10 * DAY) };
    expect(progressAfter(account('a'), read, pageShape([]), now)).toEqual({ syncedFrom: ago(40 * DAY) });
  });

  it("never stays on one second when a whole page is that second's", () => {
    const read: PlannedRead = { accountId: 'a', kind: 'history', from: ago(40 * DAY), to: ago(10 * DAY) };
    const page = pageShape(Array.from({ length: 500 }, () => ago(10 * DAY)));
    expect(progressAfter(account('a'), read, page, now)).toEqual({ syncedFrom: new Date(ago(10 * DAY).getTime() - 1000) });
  });
});

describe('coveredRange', () => {
  it('is the whole window for a page in full, and after its oldest line for one cut short', () => {
    const read: PlannedRead = { accountId: 'a', kind: 'forward', from: ago(DAY), to: now };
    expect(coveredRange(read, pageShape([]))).toEqual({ after: new Date(ago(DAY).getTime() - 1), until: now });
    const oldest = ago(MINUTE * 600);
    expect(coveredRange(read, pageShape(Array.from({ length: 500 }, () => oldest)))).toEqual({ after: oldest, until: now });
  });
});
