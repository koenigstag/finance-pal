import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, IsNull, Repository } from 'typeorm';
import {
  MonobankAccount,
  MonobankStatementItem,
  Profile,
  Transaction,
  TransactionType,
  type Account,
  type Category,
  type CategoryRule,
  type MonobankConnection,
} from '@ft/api-database';
import { inSavepoint } from '../_core/database/after-commit';
import { TransactionsService } from '../ledger/transactions/transactions.service';
import { ExternalLookupService } from '../external/external-lookup.service';
import { ExternalTransactionsService, type Recorder } from '../external/external-transactions.service';
import { hashIdempotencyKey, movementFingerprint } from '../external/idempotency';
import { candidateWindow, paymentMatch } from '../external/payment-match';
import { categoryByRules, type FiledUnder } from '../external/notifications/category-by-rules';
import { categoryByMcc, MOVEMENT_MCCS } from './mcc-categories';
import { fromMinorUnits } from './currency-codes';
import type { MonobankStatementItem as StatementLine } from './monobank-api';
import { coveredRange, pageShape, progressAfter, type AccountProgress, type PlannedRead } from './sync-plan';

// What everything the sync records says it came from, as an API key's name would.
export const MONOBANK_SOURCE = 'monobank';
// As the import of a backup words it.
// In the language of whoever connected the bank, the one the rest of their app speaks.
const OPENING_BALANCE_NOTES: Record<string, string> = {
  en: 'Opening balance',
  uk: 'Початковий залишок',
  ru: 'Начальный остаток',
};

export function openingBalanceNote(language: string | undefined): string {
  return (language && OPENING_BALANCE_NOTES[language]) || OPENING_BALANCE_NOTES['en'];
}

const SECOND = 1000;
const DAY = 24 * 60 * 60 * SECOND;
// The two sides of a move between two of one's own accounts are a moment apart.
const PAIR_WINDOW_MS = 2 * 60 * SECOND;
// A hold that settles as a new line does so within days.
const HOLD_SETTLES_WITHIN_MS = 10 * DAY;
// Only what has just happened is news to the group; what a read catching up brings in isn't.
const NEWS_WITHIN_MS = DAY;
// How many earlier lines of a kind of shop are asked about its category, and how many must agree.
const MCC_LOOKBACK = 5;
const MCC_AGREEING = 2;
const NOTE_MAX = 1000;

/** A card or jar being read, and the account of the group it's synced into. */
export interface SyncedAccount {
  account: MonobankAccount;
  linked: Account;
}

export interface PageContext {
  connection: MonobankConnection;
  synced: SyncedAccount;
  // Every synced account of the connection, this one included: the other side of a transfer.
  all: readonly SyncedAccount[];
  // The oldest line of this account still a hold, for working out its progress.
  progress: AccountProgress;
}

export interface ImportOutcome {
  recorded: number;
  updated: number;
  removed: number;
  skipped: number;
}

interface Lookups {
  categories: Category[];
  rules: CategoryRule[];
}

/**
 * Turns a page of a statement into the group's transactions, as the member who connected the bank,
 * through the same services as the app and the external API — permissions, validation, balances,
 * realtime updates and settling planned payments are theirs. Runs inside the caller's transaction
 * (see withRlsUser); each line in a savepoint of its own (see inSavepoint), so one the app refuses
 * is passed over rather than holding up every line after it.
 *
 * - A line read before is brought up to date: a hold that settles, an amount that changes.
 * - A hold that's gone from a stretch read in full was cancelled, and its transaction goes too. One
 *   that settles as a new line keeps its transaction.
 * - A move between two synced accounts is one transfer, not an expense on one and an income on the
 *   other; a planned transfer between them takes it.
 * - The category comes from the group's rules, then from what earlier lines from the same shop were
 *   filed under, then from earlier lines of the same kind of shop, then from the MCC.
 * - An account the sync made has its opening balance kept so that its balance is the bank's.
 */
@Injectable()
export class StatementImporter {
  private readonly logger = new Logger(StatementImporter.name);

  constructor(
    @InjectRepository(MonobankAccount) private readonly accounts: Repository<MonobankAccount>,
    @InjectRepository(MonobankStatementItem) private readonly items: Repository<MonobankStatementItem>,
    @InjectRepository(Transaction) private readonly stored: Repository<Transaction>,
    @InjectRepository(Profile) private readonly profiles: Repository<Profile>,
    private readonly transactions: TransactionsService,
    private readonly external: ExternalTransactionsService,
    private readonly lookup: ExternalLookupService,
  ) {}

  async importPage(context: PageContext, read: PlannedRead, lines: readonly StatementLine[], now: Date): Promise<ImportOutcome> {
    const { account } = context.synced;
    const outcome: ImportOutcome = { recorded: 0, updated: 0, removed: 0, skipped: 0 };
    const ids = lines.map((line) => line.id);
    const known = await this.items.find({
      where: [
        ...(ids.length > 0 ? [{ monobankAccountId: account.id, itemId: In(ids) }] : []),
        { monobankAccountId: account.id, hold: true },
      ],
    });
    const byId = new Map(known.map((row) => [row.itemId, row]));
    const inPage = new Set(ids);
    // Holds read before and missing now: settled as a new line, or cancelled.
    const vanished = known.filter((row) => row.hold && !inPage.has(row.itemId));
    let lookups: Lookups | null = null;
    const lookupsOnce = async () => (lookups ??= await this.lookups(context.connection.groupId));
    const news = read.kind === 'forward';

    for (const line of [...lines].sort((a, b) => a.time - b.time)) {
      try {
        const result = await inSavepoint(
          this.items.manager,
          async () => {
            const row = byId.get(line.id);
            if (row) {
              return this.refresh(context, row, line);
            }
            const settledHold = line.hold ? null : settledFrom(vanished, line);
            if (settledHold) {
              vanished.splice(vanished.indexOf(settledHold), 1);
              return this.rekey(context, settledHold, line);
            }
            return this.record(context, line, lookupsOnce, news && now.getTime() - line.time * SECOND <= NEWS_WITHIN_MS);
          },
          () => true,
        );
        outcome[result]++;
      } catch (error) {
        // No longer allowed to record at all: the whole sync stops, and says why.
        if (error instanceof ForbiddenException) {
          throw error;
        }
        // Kept with no transaction, so it isn't tried again on every read.
        this.logger.warn(`Passed over monobank line ${line.id} of ${account.id}: ${(error as Error).message}`);
        await this.items.save(this.items.create(rowOf(account, line, null)));
        outcome.skipped++;
      }
    }

    const covered = coveredRange(read, pageShape(lines.map((line) => new Date(line.time * SECOND))));
    for (const hold of vanished) {
      if (hold.time > covered.after && hold.time <= covered.until) {
        await this.cancel(context, hold);
        outcome.removed++;
      }
    }

    await this.accounts.update(
      { id: account.id },
      progressAfter(context.progress, read, pageShape(lines.map((line) => new Date(line.time * SECOND))), now),
    );
    if (account.createdAccount) {
      await this.keepOpeningBalance(context, now);
    }
    return outcome;
  }

  private async lookups(groupId: string): Promise<Lookups> {
    return { categories: await this.lookup.categoriesOf(groupId), rules: await this.lookup.categoryRulesOf(groupId) };
  }

  // A line read before: a hold settling keeps its transaction, and a changed amount moves it.
  private async refresh(context: PageContext, row: MonobankStatementItem, line: StatementLine): Promise<keyof ImportOutcome> {
    const same =
      row.hold === line.hold &&
      row.amount === line.amount &&
      row.operationAmount === line.operationAmount &&
      row.balance === line.balance &&
      row.description === line.description;
    if (same) {
      return 'skipped';
    }
    if (row.amount !== line.amount && row.transactionId) {
      await this.reprice(context, row.transactionId, line.amount);
    }
    await this.items.update({ monobankAccountId: row.monobankAccountId, itemId: row.itemId }, changesOf(line));
    return 'updated';
  }

  // A hold that settled as a line of its own: the line takes over the hold's transaction.
  private async rekey(context: PageContext, hold: MonobankStatementItem, line: StatementLine): Promise<keyof ImportOutcome> {
    if (hold.transactionId && hold.amount !== line.amount) {
      await this.reprice(context, hold.transactionId, line.amount);
    }
    await this.items.delete({ monobankAccountId: hold.monobankAccountId, itemId: hold.itemId });
    await this.items.save(this.items.create(rowOf(context.synced.account, line, hold.transactionId)));
    return 'updated';
  }

  // The amount of an expense or income the bank changed; anything else someone set stays theirs.
  private async reprice(context: PageContext, transactionId: string, amount: number): Promise<void> {
    const transaction = await this.stored.findOne({ where: { id: transactionId } });
    const type = amount < 0 ? TransactionType.EXPENSE : TransactionType.INCOME;
    if (!transaction || transaction.type !== type || amount === 0) {
      return;
    }
    const { userId, groupId } = context.connection;
    await this.transactions.update(userId, groupId, transactionId, {
      amount: fromMinorUnits(amount, context.synced.account.currencyCode),
    });
  }

  // A cancelled hold: its money is back, so its transaction goes, unless someone deleted it already.
  private async cancel(context: PageContext, hold: MonobankStatementItem): Promise<void> {
    if (hold.transactionId) {
      const transaction = await this.stored.findOne({ where: { id: hold.transactionId } });
      if (transaction) {
        await this.transactions.remove(context.connection.userId, context.connection.groupId, transaction.id);
      }
    }
    await this.items.delete({ monobankAccountId: hold.monobankAccountId, itemId: hold.itemId });
  }

  private async record(
    context: PageContext,
    line: StatementLine,
    lookups: () => Promise<Lookups>,
    announce: boolean,
  ): Promise<keyof ImportOutcome> {
    const { account } = context.synced;
    // Moves no money: kept, so it isn't looked at again, and recorded as nothing.
    if (line.amount === 0) {
      await this.items.save(this.items.create(rowOf(account, line, null)));
      return 'skipped';
    }

    const transactionId = (await this.transfer(context, line)) ?? (await this.expenseOrIncome(context, line, lookups, announce));
    await this.items.save(this.items.create(rowOf(account, line, transactionId)));
    return 'recorded';
  }

  private async expenseOrIncome(
    context: PageContext,
    line: StatementLine,
    lookups: () => Promise<Lookups>,
    announce: boolean,
  ): Promise<string> {
    const { account, linked } = context.synced;
    const type = line.amount < 0 ? 'expense' : 'income';
    const filed = await this.categorize(context, line, type, await lookups());
    const note = noteOf(line);
    const { transaction } = await this.external.create(
      recorderOf(context.connection),
      {
        type,
        amount: fromMinorUnits(line.amount, account.currencyCode),
        accountId: linked.id,
        date: new Date(line.time * SECOND).toISOString(),
        ...(note && { note }),
        ...(filed && { categoryId: filed.categoryId }),
        ...(filed?.subcategoryId && { subcategoryId: filed.subcategoryId }),
      },
      lineKey(account, line.id),
      { settle: true, announce },
    );
    return transaction.id;
  }

  /**
   * The other side of a move between two synced accounts, read before: a line moments apart on
   * another of them, for the same money the other way, recorded by the sync as an expense or an
   * income. When there's exactly one, the two become one transfer, and its id comes back.
   */
  private async transfer(context: PageContext, line: StatementLine): Promise<string | null> {
    const { account, linked } = context.synced;
    const others = context.all.filter((other) => other.account.id !== account.id && other.linked.id !== linked.id);
    if (others.length === 0) {
      return null;
    }
    const at = line.time * SECOND;
    const rows = await this.items.find({
      where: {
        monobankAccountId: In(others.map((other) => other.account.id)),
        time: Between(new Date(at - PAIR_WINDOW_MS), new Date(at + PAIR_WINDOW_MS)),
      },
    });
    const otherOf = (row: MonobankStatementItem) => others.find((other) => other.account.id === row.monobankAccountId) as SyncedAccount;
    const fitting = rows.filter(
      (row) =>
        row.transactionId !== null &&
        Math.sign(row.amount) === -Math.sign(line.amount) &&
        sameMoney(account, line, otherOf(row).account, row),
    );
    if (fitting.length === 0) {
      return null;
    }
    const recorded = await this.stored.find({ where: { id: In(fitting.map((row) => row.transactionId as string)) } });
    const pairs = fitting.flatMap((row) => {
      const transaction = recorded.find((candidate) => candidate.id === row.transactionId);
      return transaction &&
        transaction.type !== TransactionType.TRANSFER &&
        transaction.source === MONOBANK_SOURCE &&
        transaction.recurringRuleId === null
        ? [{ row, transaction }]
        : [];
    });
    if (pairs.length !== 1) {
      return null;
    }
    const [{ row, transaction: counterpart }] = pairs;
    const other = otherOf(row);

    const outgoing = line.amount < 0 ? { ...context.synced, amount: line.amount } : { ...other, amount: row.amount };
    const incoming = line.amount < 0 ? { ...other, amount: row.amount } : { ...context.synced, amount: line.amount };
    const { userId, groupId } = context.connection;
    await this.transactions.remove(userId, groupId, counterpart.id);

    const date = new Date(Math.min(at, row.time.getTime()));
    const amount = fromMinorUnits(outgoing.amount, outgoing.account.currencyCode);
    const destAmount =
      outgoing.linked.currencyId === incoming.linked.currencyId
        ? undefined
        : fromMinorUnits(incoming.amount, incoming.account.currencyCode);
    const note = line.amount < 0 ? noteOf(line) : counterpart.note;
    const movement = { type: 'transfer', amount, accountId: outgoing.linked.id, toAccountId: incoming.linked.id, destAmount };
    const key = lineKey(account, line.id);

    const id =
      (await this.settlePlannedTransfer(context, movement, date, note, key)) ??
      (
        await this.external.create(
          recorderOf(context.connection),
          { ...movement, type: 'transfer', date: date.toISOString(), ...(note && { note }) },
          key,
          { announce: false },
        )
      ).transaction.id;
    await this.items.update({ monobankAccountId: row.monobankAccountId, itemId: row.itemId }, { transactionId: id });
    return id;
  }

  // A transfer planned between the same two accounts takes the one that happened, as a planned
  // payment takes a payment (see paymentMatch).
  private async settlePlannedTransfer(
    context: PageContext,
    movement: { type: string; amount: string; accountId: string; toAccountId: string; destAmount?: string },
    at: Date,
    note: string | null,
    key: string,
  ): Promise<string | null> {
    const { from, to } = candidateWindow(at);
    const { userId, groupId } = context.connection;
    const candidates = await this.stored.find({
      select: { id: true, date: true, amount: true, categoryId: true, recurringRuleId: true },
      where: {
        groupId,
        type: TransactionType.TRANSFER,
        accountId: movement.accountId,
        toAccountId: movement.toAccountId,
        idempotencyKey: IsNull(),
        date: Between(from, to),
      },
    });
    const match = paymentMatch(candidates, { at, amount: movement.amount, categoryId: null });
    if (!match) {
      return null;
    }
    await this.transactions.settle(
      userId,
      groupId,
      match.id,
      { at, amount: movement.amount, categoryId: null, subcategoryId: null, note },
      { key: hashIdempotencyKey(key), fingerprint: movementFingerprint(movement) },
    );
    if (movement.destAmount) {
      await this.transactions.update(userId, groupId, match.id, { destAmount: movement.destAmount });
    }
    return match.id;
  }

  private async categorize(
    context: PageContext,
    line: StatementLine,
    type: 'expense' | 'income',
    { categories, rules }: Lookups,
  ): Promise<FiledUnder | null> {
    if (line.description) {
      const byRule = categoryByRules(rules, categories, type, line.description);
      if (byRule) {
        return byRule;
      }
    }
    const learned = await this.learned(context.connection.groupId, line, type, categories);
    if (learned) {
      return learned;
    }
    return type === 'expense' ? categoryByMcc(categories, line.mcc) : null;
  }

  /**
   * What earlier lines told about the category: the latest line from the same shop that has one,
   * or failing that, a category most of the latest lines of the same kind of shop share.
   */
  private async learned(groupId: string, line: StatementLine, type: string, categories: readonly Category[]): Promise<FiledUnder | null> {
    const inUse = (filed: FiledUnder) => usable(categories, filed, type);
    if (line.description) {
      const shop: FiledUnder[] = await this.items.query(
        `SELECT t.category_id AS "categoryId", t.subcategory_id AS "subcategoryId"
         FROM monobank_statement_items i JOIN transactions t ON t.id = i.transaction_id
         WHERE i.group_id = $1 AND lower(i.description) = lower($2)
           AND t.deleted_at IS NULL AND t.type = $3 AND t.category_id IS NOT NULL
         ORDER BY i.time DESC LIMIT 1`,
        [groupId, line.description, type],
      );
      if (shop[0] && inUse(shop[0])) {
        return shop[0];
      }
    }
    if (line.mcc === 0 || MOVEMENT_MCCS.has(line.mcc)) {
      return null;
    }
    const kind: FiledUnder[] = await this.items.query(
      `SELECT t.category_id AS "categoryId", t.subcategory_id AS "subcategoryId"
       FROM monobank_statement_items i JOIN transactions t ON t.id = i.transaction_id
       WHERE i.group_id = $1 AND i.mcc = $2
         AND t.deleted_at IS NULL AND t.type = $3 AND t.category_id IS NOT NULL
       ORDER BY i.time DESC LIMIT ${MCC_LOOKBACK}`,
      [groupId, line.mcc, type],
    );
    const votes = new Map<string, { filed: FiledUnder; count: number }>();
    for (const filed of kind) {
      const key = `${filed.categoryId}:${filed.subcategoryId ?? ''}`;
      const vote = votes.get(key) ?? { filed, count: 0 };
      vote.count++;
      votes.set(key, vote);
    }
    const [top] = [...votes.values()].sort((a, b) => b.count - a.count);
    return top && top.count >= MCC_AGREEING && top.count * 2 > kind.length && inUse(top.filed) ? top.filed : null;
  }

  /**
   * An account the sync made starts from the balance it had before its oldest line read, dated
   * just before it, so that with every line since recorded its balance is the bank's. With no line
   * read yet, from what it holds now. Deleted by someone, it's left to them from then on.
   */
  private async keepOpeningBalance(context: PageContext, now: Date): Promise<void> {
    const { account, linked } = context.synced;
    const fresh = await this.accounts.findOneOrFail({ where: { id: account.id } });
    const oldest = await this.items.findOne({ where: { monobankAccountId: account.id }, order: { time: 'ASC' } });
    const minor = oldest ? oldest.balance - oldest.amount - fresh.creditLimit : fresh.balance;
    const date = oldest ? new Date(oldest.time.getTime() - SECOND) : (fresh.syncedFrom ?? now);
    const { userId, groupId } = context.connection;

    const existing = fresh.openingTransactionId
      ? await this.stored.findOne({ where: { id: fresh.openingTransactionId }, withDeleted: true })
      : null;
    if (existing?.deletedAt) {
      await this.accounts.update({ id: account.id }, { createdAccount: false, openingTransactionId: null });
      return;
    }

    const type = minor >= 0 ? TransactionType.INCOME : TransactionType.EXPENSE;
    const amount = fromMinorUnits(minor, account.currencyCode);
    if (existing && existing.type === type && minor !== 0) {
      if (existing.amount !== amount || existing.date.getTime() !== date.getTime()) {
        await this.transactions.update(userId, groupId, existing.id, { amount, date: date.toISOString() });
      }
      return;
    }
    if (existing) {
      await this.transactions.remove(userId, groupId, existing.id);
    }
    let openingTransactionId: string | null = null;
    if (minor !== 0) {
      const profile = await this.profiles.findOne({ where: { id: userId }, select: { id: true, language: true } });
      const { transaction } = await this.transactions.create(
        userId,
        groupId,
        {
          type,
          date: date.toISOString(),
          amount,
          currencyId: linked.currencyId,
          accountId: linked.id,
          note: openingBalanceNote(profile?.language),
          source: MONOBANK_SOURCE,
        },
        undefined,
        { announce: false },
      );
      openingTransactionId = transaction.id;
    }
    await this.accounts.update({ id: account.id }, { openingTransactionId });
  }
}

function recorderOf(connection: MonobankConnection): Recorder {
  return { userId: connection.userId, groupId: connection.groupId, name: MONOBANK_SOURCE };
}

// A line's idempotency key: the same line read twice is the same transaction.
export function lineKey(account: MonobankAccount, itemId: string): string {
  return `monobank:${account.externalId}:${itemId}`;
}

// The shop or person, and what was written with a transfer.
export function noteOf(line: StatementLine): string | null {
  const parts = [line.description.trim(), line.comment?.trim() ?? ''].filter(Boolean);
  const note = parts.join(' · ');
  return note ? note.slice(0, NOTE_MAX) : null;
}

/**
 * Whether two lines on two accounts are one move of money: the same sum, or, between currencies,
 * what one side paid in the other side's currency.
 */
export function sameMoney(
  account: Pick<MonobankAccount, 'currencyCode'>,
  line: Pick<StatementLine, 'amount' | 'operationAmount' | 'currencyCode'>,
  otherAccount: Pick<MonobankAccount, 'currencyCode'>,
  other: Pick<MonobankStatementItem, 'amount' | 'operationAmount' | 'currencyCode'>,
): boolean {
  if (account.currencyCode === otherAccount.currencyCode) {
    return Math.abs(line.amount) === Math.abs(other.amount);
  }
  return (
    (line.currencyCode === otherAccount.currencyCode && Math.abs(line.operationAmount) === Math.abs(other.amount)) ||
    (other.currencyCode === account.currencyCode && Math.abs(other.operationAmount) === Math.abs(line.amount))
  );
}

/**
 * The hold a settled line is, when it came under an id of its own: one gone from the statement,
 * for the same payment — the same sum in the currency paid, the same way — made shortly before.
 * The nearest in time, should there be several.
 */
export function settledFrom(
  holds: readonly MonobankStatementItem[],
  line: Pick<StatementLine, 'time' | 'amount' | 'operationAmount' | 'currencyCode'>,
): MonobankStatementItem | null {
  const at = line.time * SECOND;
  const fitting = holds.filter(
    (hold) =>
      Math.sign(hold.amount) === Math.sign(line.amount) &&
      hold.operationAmount === line.operationAmount &&
      hold.currencyCode === line.currencyCode &&
      hold.time.getTime() <= at + DAY &&
      at - hold.time.getTime() <= HOLD_SETTLES_WITHIN_MS,
  );
  fitting.sort((a, b) => Math.abs(at - a.time.getTime()) - Math.abs(at - b.time.getTime()));
  return fitting[0] ?? null;
}

function changesOf(line: StatementLine) {
  return {
    time: new Date(line.time * SECOND),
    amount: line.amount,
    operationAmount: line.operationAmount,
    currencyCode: line.currencyCode,
    balance: line.balance,
    hold: line.hold,
    mcc: line.mcc,
    description: line.description,
  };
}

function rowOf(account: MonobankAccount, line: StatementLine, transactionId: string | null): Partial<MonobankStatementItem> {
  return { monobankAccountId: account.id, itemId: line.id, groupId: account.groupId, transactionId, ...changesOf(line) };
}

// A category earlier lines were filed under, if it's still one to file this one under.
function usable(categories: readonly Category[], filed: FiledUnder, type: string): boolean {
  const ok = (id: string | null) => {
    const category = categories.find((candidate) => candidate.id === id);
    return category !== undefined && !category.archived && category.type === type;
  };
  return ok(filed.categoryId) && (filed.subcategoryId === null || ok(filed.subcategoryId));
}
