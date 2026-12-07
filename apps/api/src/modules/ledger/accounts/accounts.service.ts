import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import { Account, AccountTarget, AccountType, Budget, RecurringRule, Transaction } from '@ft/api-database';
import { ACCOUNT_TYPES, type Action, type AppAbility, type NotificationBank, type Subject } from '@ft/shared-contracts';
import { AbilityFactory } from '../../_core/authz/ability.factory';
import { RealtimeEmitterService } from '../../realtime/realtime-emitter.service';
import { sortOrderChanges } from './account-order';

// The shared string union, not api-database's TypeORM enum — see the identical comment on
// GroupWithRole.role in GroupsService for why (assignable one way, not the other).
export interface CreateAccountInput {
  type?: (typeof ACCOUNT_TYPES)[number];
  name: string;
  currencyId: number;
  isFavourite?: boolean;
  icon?: string | null;
  color?: string | null;
  description?: string;
  isIncludedInBalance?: boolean;
  notificationBank?: NotificationBank | null;
  notificationCard?: string | null;
  sortOrder?: number;
}

export type UpdateAccountInput = Partial<CreateAccountInput>;

export interface AccountUsage {
  transactionCount: number;
  plannedTransactionCount: number;
  recurringRuleCount: number;
  budgetCount: number;
}

export interface UpsertAccountTargetInput {
  limitAmount?: string | null;
  goalAmount?: string | null;
}

export interface AccountWithBalance {
  account: Account;
  // Excludes future-dated transactions; account.cachedBalance includes them. See withBalances().
  balance: string;
}

// cached_balance is kept up to date by a trigger on transactions, which fires on insert/update/
// delete only. A future-dated transaction becoming a past one is not a database event, so a
// date filter inside that trigger would leave balances permanently stale. Instead the trigger
// keeps summing everything, and the not-yet-happened tail is subtracted here on read — through
// the very function the trigger uses, so the two can't disagree about what a row contributes.
// Arithmetic stays in Postgres numeric; the result arrives as a string, never a JS float.
const BALANCES_EXCLUDING_FUTURE_SQL = `
  SELECT a.id,
         (a.cached_balance - COALESCE(SUM(transaction_balance_contribution(
            t.deleted_at, t.type, t.amount, t.dest_amount, t.account_id, t.to_account_id, a.id
         )), 0))::numeric(14, 2)::text AS balance
  FROM accounts a
  LEFT JOIN transactions t
    ON (t.account_id = a.id OR t.to_account_id = a.id)
   AND t.date > now()
   AND t.deleted_at IS NULL
  WHERE a.id = ANY($1::uuid[])
  GROUP BY a.id, a.cached_balance
`;

@Injectable()
export class AccountsService {
  constructor(
    @InjectRepository(Account) private readonly accounts: Repository<Account>,
    @InjectRepository(AccountTarget) private readonly targets: Repository<AccountTarget>,
    @InjectRepository(Transaction) private readonly transactions: Repository<Transaction>,
    @InjectRepository(RecurringRule) private readonly recurringRules: Repository<RecurringRule>,
    @InjectRepository(Budget) private readonly budgets: Repository<Budget>,
    private readonly abilities: AbilityFactory,
    private readonly realtime: RealtimeEmitterService,
  ) {}

  async list(userId: string, groupId: string, includeArchived: boolean): Promise<AccountWithBalance[]> {
    await this.authorize(userId, groupId, 'read', 'Account');
    const accounts = await this.accounts.find({
      where: includeArchived ? { groupId } : { groupId, archived: false },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    return this.withBalances(accounts);
  }

  async get(userId: string, groupId: string, accountId: string): Promise<AccountWithBalance> {
    await this.authorize(userId, groupId, 'read', 'Account');
    return this.withBalance(await this.findOrFail(groupId, accountId));
  }

  @Transactional()
  async create(userId: string, groupId: string, input: CreateAccountInput): Promise<AccountWithBalance> {
    await this.authorize(userId, groupId, 'create', 'Account');
    const account = this.accounts.create({
      ...input,
      type: input.type as AccountType | undefined,
      // A new account goes last unless told otherwise. Left at 0 it would come first wherever the
      // accounts had been put in order — before the very one numbered 0 if it came along later.
      sortOrder: input.sortOrder ?? (await this.nextSortOrder(groupId)),
      groupId,
      createdBy: userId,
    });
    const saved = await this.accounts.save(account);
    if (input.isFavourite) {
      await this.clearOtherFavourites(groupId, saved.id);
    }
    this.realtime.emitToGroup(groupId, { resourceType: 'Account', resourceId: saved.id, action: 'created', groupId });
    return this.withBalance(saved);
  }

  @Transactional()
  async update(
    userId: string,
    groupId: string,
    accountId: string,
    patch: UpdateAccountInput,
  ): Promise<AccountWithBalance> {
    await this.authorize(userId, groupId, 'update', 'Account');
    const before = await this.findOrFail(groupId, accountId);
    await this.accounts.update({ id: accountId, groupId }, { ...patch, type: patch.type as AccountType | undefined });
    if (patch.isFavourite) {
      await this.clearOtherFavourites(groupId, accountId);
    }
    // Only debt and savings accounts are budgeted for: a regular one has nothing to save up or pay
    // off. And an account's lines are counted in its currency, so they follow it.
    if (patch.type === 'regular' && before.type !== 'regular') {
      await this.budgets.delete({ groupId, accountId });
    } else if (patch.currencyId !== undefined && patch.currencyId !== before.currencyId) {
      await this.budgets.update({ groupId, accountId }, { currencyId: patch.currencyId });
    }
    const updated = await this.findOrFail(groupId, accountId);
    this.realtime.emitToGroup(groupId, { resourceType: 'Account', resourceId: accountId, action: 'updated', groupId });
    return this.withBalance(updated);
  }

  // A group has at most one favourite account — the one new transactions start on — so marking
  // one unmarks the rest. The other rows' change reaches clients with this request's Account event.
  private async clearOtherFavourites(groupId: string, favouriteId: string): Promise<void> {
    await this.accounts.update({ groupId, id: Not(favouriteId), isFavourite: true }, { isFavourite: false });
  }

  // One past the last of the group's accounts, archived ones included: one brought back later
  // still comes after it, as it did before it was put away.
  private async nextSortOrder(groupId: string): Promise<number> {
    const last = await this.accounts.maximum('sortOrder', { groupId });
    return last === null ? 0 : last + 1;
  }

  /**
   * Puts the accounts in the order given: each takes its place in the list as its sortOrder.
   * Nothing else about an account changes here — not its kind, which decides the section it is
   * shown in; that's what update() is for.
   *
   * The caller sends the list it is showing rather than one account's new place, so an order
   * settled from several drags arrives as one request, and the result doesn't depend on which
   * sortOrder values the rows happened to hold.
   */
  @Transactional()
  async reorder(userId: string, groupId: string, accountIds: string[]): Promise<AccountWithBalance[]> {
    await this.authorize(userId, groupId, 'update', 'Account');
    if (new Set(accountIds).size !== accountIds.length) {
      throw new BadRequestException('An account cannot appear twice in the order');
    }
    const found = await this.accounts.find({ where: { groupId, id: In(accountIds) } });
    const byId = new Map(found.map((account) => [account.id, account]));
    const ordered = accountIds.map((accountId) => {
      const account = byId.get(accountId);
      if (!account) {
        throw new NotFoundException('Account not found');
      }
      return account;
    });

    // One at a time, as everywhere else here: the request's RLS transaction holds a single
    // connection, and only the rows that actually moved are written.
    const changes = sortOrderChanges(ordered);
    for (const { id, sortOrder } of changes) {
      await this.accounts.update({ id, groupId }, { sortOrder });
    }
    if (changes.length === 0) {
      return this.withBalances(ordered);
    }

    this.realtime.emitToGroup(groupId, {
      resourceType: 'Account',
      // One event for the whole reorder, naming the first account in it: what other tabs do with it
      // is refetch the list, which is the same however many rows moved.
      resourceId: ordered[0].id,
      action: 'reordered',
      groupId,
    });
    const renumbered = await this.accounts.find({ where: { groupId, id: In(accountIds) } });
    const updatedById = new Map(renumbered.map((account) => [account.id, account]));
    return this.withBalances(ordered.map((account) => updatedById.get(account.id) ?? account));
  }

  @Transactional()
  async archive(userId: string, groupId: string, accountId: string): Promise<AccountWithBalance> {
    await this.authorize(userId, groupId, 'update', 'Account');
    await this.findOrFail(groupId, accountId);
    await this.accounts.update({ id: accountId, groupId }, { archived: true, archivedAt: new Date() });
    const account = await this.findOrFail(groupId, accountId);
    this.realtime.emitToGroup(groupId, { resourceType: 'Account', resourceId: accountId, action: 'archived', groupId });
    return this.withBalance(account);
  }

  @Transactional()
  async restore(userId: string, groupId: string, accountId: string): Promise<AccountWithBalance> {
    await this.authorize(userId, groupId, 'update', 'Account');
    await this.findOrFail(groupId, accountId);
    await this.accounts.update({ id: accountId, groupId }, { archived: false, archivedAt: null });
    const account = await this.findOrFail(groupId, accountId);
    this.realtime.emitToGroup(groupId, { resourceType: 'Account', resourceId: accountId, action: 'restored', groupId });
    return this.withBalance(account);
  }

  @Transactional()
  async usage(userId: string, groupId: string, accountId: string): Promise<AccountUsage> {
    await this.authorize(userId, groupId, 'read', 'Account');
    await this.findOrFail(groupId, accountId);
    // One after another: the request's RLS transaction holds a single connection.
    const now = new Date();
    const transactionCount = await this.referencing(this.transactions, groupId, accountId).andWhere('date <= :now', { now }).getCount();
    const plannedTransactionCount = await this.referencing(this.transactions, groupId, accountId).andWhere('date > :now', { now }).getCount();
    const recurringRuleCount = await this.referencing(this.recurringRules, groupId, accountId).getCount();
    const budgetCount = await this.budgets.count({ where: { groupId, accountId } });
    return { transactionCount, plannedTransactionCount, recurringRuleCount, budgetCount };
  }

  /**
   * Deletes the account and everything that only makes sense with it: its transactions, including
   * transfers from or to it (so the other account's balance loses that transfer too), and the
   * recurring rules using it, which would otherwise keep failing to materialize occurrences.
   * All soft deletes, in one database transaction.
   */
  @Transactional()
  async remove(userId: string, groupId: string, accountId: string): Promise<AccountWithBalance> {
    await this.authorize(userId, groupId, 'delete', 'Account');
    await this.authorize(userId, groupId, 'delete', 'Transaction');
    await this.authorize(userId, groupId, 'delete', 'RecurringRule');
    const result = await this.withBalance(await this.findOrFail(groupId, accountId));

    // Rules first: the scheduler locks a rule while it materializes occurrences, so deleting the
    // rule waits for (or blocks) a run that could otherwise add a transaction after the next step.
    await this.referencing(this.recurringRules, groupId, accountId).softDelete().execute();
    // Balances follow on their own: the transactions trigger counts a deleted row as zero.
    await this.referencing(this.transactions, groupId, accountId).softDelete().execute();
    await this.budgets.delete({ groupId, accountId });
    await this.accounts.softDelete({ id: accountId, groupId });
    this.realtime.emitToGroup(groupId, { resourceType: 'Account', resourceId: accountId, action: 'deleted', groupId });
    return result;
  }

  // Live rows of a transactions-shaped table that draw from or pay into the account. Already
  // deleted ones are left out, so deleting the account doesn't overwrite when they were deleted.
  private referencing<T extends Transaction | RecurringRule>(repository: Repository<T>, groupId: string, accountId: string) {
    return repository
      .createQueryBuilder('row')
      .where('group_id = :groupId', { groupId })
      .andWhere('(account_id = :accountId OR to_account_id = :accountId)', { accountId })
      .andWhere('deleted_at IS NULL');
  }

  @Transactional()
  async upsertTarget(
    userId: string,
    groupId: string,
    accountId: string,
    input: UpsertAccountTargetInput,
  ): Promise<AccountTarget> {
    await this.authorize(userId, groupId, 'update', 'AccountTarget');
    await this.findOrFail(groupId, accountId);

    const existing = await this.targets.findOneBy({ accountId });
    const target = this.targets.create({
      accountId,
      limitAmount: input.limitAmount !== undefined ? input.limitAmount : (existing?.limitAmount ?? null),
      goalAmount: input.goalAmount !== undefined ? input.goalAmount : (existing?.goalAmount ?? null),
    });
    const saved = await this.targets.save(target);
    this.realtime.emitToGroup(groupId, {
      resourceType: 'AccountTarget',
      resourceId: accountId,
      action: 'updated',
      groupId,
    });
    return saved;
  }

  private async withBalance(account: Account): Promise<AccountWithBalance> {
    const [result] = await this.withBalances([account]);
    return result;
  }

  private async withBalances(accounts: Account[]): Promise<AccountWithBalance[]> {
    if (accounts.length === 0) {
      return [];
    }
    const rows: { id: string; balance: string }[] = await this.accounts.query(BALANCES_EXCLUDING_FUTURE_SQL, [
      accounts.map((account) => account.id),
    ]);
    const balanceById = new Map(rows.map((row) => [row.id, row.balance]));
    // Every id was just read from accounts inside this same transaction, so each has a row.
    return accounts.map((account) => ({ account, balance: balanceById.get(account.id) as string }));
  }

  private async findOrFail(groupId: string, accountId: string): Promise<Account> {
    const account = await this.accounts.findOneBy({ id: accountId, groupId });
    if (!account) {
      throw new NotFoundException('Account not found');
    }
    return account;
  }

  private async authorize(userId: string, groupId: string, action: Action, subject: Subject): Promise<void> {
    const ctx = await this.abilities.forGroup(userId, groupId);
    assertCan(ctx.ability, action, subject);
  }
}

function assertCan(ability: AppAbility, action: Action, subject: Subject): void {
  if (!ability.can(action, subject)) {
    throw new ForbiddenException(`Not allowed to ${action} ${subject}`);
  }
}
