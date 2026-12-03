import type { Repository } from 'typeorm';
import type { Transaction, TransactionTag } from '@ft/api-database';
import { defineAbilityFor } from '@ft/shared-contracts';
import type { AbilityFactory } from '../../_core/authz/ability.factory';
import { TransactionsService, type ListTransactionsFilter } from './transactions.service';

// The decorator wants a registered data source; these tests have none, and nothing here depends on
// a real transaction.
jest.mock('typeorm-transactional', () => ({ Transactional: () => () => undefined }));

const GROUP = '00000000-0000-4000-8000-000000000001';
const USER = '00000000-0000-4000-8000-000000000002';
const LOAN = '00000000-0000-4000-8000-000000000003';

// The WHERE that list() builds, as TypeORM would put it together: every condition after the first
// joined on with a bare AND, nothing wrapped in brackets for it.
async function whereOf(filter: ListTransactionsFilter): Promise<{ sql: string; params: Record<string, unknown> }> {
  const conditions: string[] = [];
  const params: Record<string, unknown> = {};
  const qb = {
    where: (sql: string, values?: Record<string, unknown>) => {
      conditions.push(sql);
      Object.assign(params, values);
      return qb;
    },
    andWhere: (sql: string, values?: Record<string, unknown>) => qb.where(sql, values),
    orderBy: () => qb,
    addOrderBy: () => qb,
    take: () => qb,
    getMany: async () => [],
  };
  const transactions = { createQueryBuilder: () => qb } as unknown as Repository<Transaction>;
  const transactionTags = { find: async () => [] } as unknown as Repository<TransactionTag>;
  const abilities = {
    forGroup: async () => ({ ability: defineAbilityFor({ role: 'member', archived: false }), groupName: 'Home' }),
  } as unknown as AbilityFactory;
  const unused = {} as never;
  const service = new TransactionsService(
    transactions,
    transactionTags,
    unused,
    unused,
    unused,
    unused,
    unused,
    abilities,
    unused,
    unused,
    unused,
    unused,
  );

  await service.list(USER, GROUP, filter);
  return { sql: conditions.join(' AND '), params };
}

describe('TransactionsService.list', () => {
  it("finds an account's transactions on either side of a transfer", async () => {
    const { sql, params } = await whereOf({ accountId: LOAN });
    expect(sql).toContain('(t.account_id = :accountId OR t.to_account_id = :accountId)');
    expect(params).toMatchObject({ groupId: GROUP, accountId: LOAN });
  });

  // Unbracketed, the OR would be weighed after the AND before it: a transfer into the account
  // would match from any group at all.
  it('keeps the account filter inside the group', async () => {
    const { sql } = await whereOf({ accountId: LOAN, type: 'transfer' });
    expect(sql).toBe(
      't.group_id = :groupId AND (t.account_id = :accountId OR t.to_account_id = :accountId) AND t.type = :type',
    );
  });

  it('finds the expenses and incomes in no category, transfers aside', async () => {
    expect(await whereOf({ uncategorized: true })).toEqual({
      sql: "t.group_id = :groupId AND t.category_id IS NULL AND t.type <> 'transfer'",
      params: { groupId: GROUP },
    });
  });

  it('finds an amount between two bounds, on either figure a transaction shows', async () => {
    const { sql, params } = await whereOf({ amountMin: '100', amountMax: '250.50' });
    expect(sql).toBe(
      't.group_id = :groupId AND ((t.amount >= :amountMin AND t.amount <= :amountMax) OR ' +
        '(t.dest_amount >= :amountMin AND t.dest_amount <= :amountMax))',
    );
    expect(params).toEqual({ groupId: GROUP, amountMin: '100', amountMax: '250.50' });
  });

  it.each([
    ['amountMin', '>='],
    ['amountAbove', '>'],
    ['amountMax', '<='],
    ['amountBelow', '<'],
  ] as const)('takes %s alone, as %s', async (name, compare) => {
    expect(await whereOf({ [name]: '1000' })).toEqual({
      sql: `t.group_id = :groupId AND ((t.amount ${compare} :${name}) OR (t.dest_amount ${compare} :${name}))`,
      params: { groupId: GROUP, [name]: '1000' },
    });
  });
});

describe('TransactionsService.settle', () => {
  const at = new Date('2026-12-03T10:00:00Z');
  const idempotency = { key: 'key-hash', fingerprint: 'fingerprint' };
  const payment = { at, amount: '12100.00', categoryId: 'housing', subcategoryId: null, note: 'ОСББ' };

  function serviceWith(existing: Partial<Transaction>) {
    let row = { id: 'rent', groupId: GROUP, type: 'expense', amount: '12000.00', currencyId: 1, categoryId: null, note: null, ...existing };
    const transactions = {
      findOne: jest.fn(async () => row),
      update: jest.fn(async (_where: unknown, values: Partial<Transaction>) => {
        row = { ...row, ...values };
      }),
    } as unknown as Repository<Transaction>;
    const transactionTags = { find: async () => [] } as unknown as Repository<TransactionTag>;
    const abilities = {
      forGroup: async () => ({ ability: defineAbilityFor({ role: 'member', archived: false }), groupName: 'Home' }),
    } as unknown as AbilityFactory;
    const push = { transactionRecorded: jest.fn() };
    const unused = {} as never;
    const service = new TransactionsService(
      transactions,
      transactionTags,
      unused,
      unused,
      unused,
      unused,
      unused,
      abilities,
      unused,
      push as never,
      unused,
      unused,
    );
    // What an update does to the row is update()'s own business, tested with it; here it only
    // takes the date a plan is brought to.
    const update = jest.spyOn(service, 'update').mockImplementation(async (_user, _group, _id, patch) => {
      row = { ...row, ...(patch.date && { date: new Date(patch.date) }), amount: patch.amount ?? row.amount };
      return { transaction: row as Transaction, tagIds: [] };
    });
    return { service, update, push, transactions: transactions as unknown as { update: jest.Mock } };
  }

  it('brings a plan to the moment it was paid, at what the bank charged, and announces it', async () => {
    const { service, update, push, transactions } = serviceWith({ date: new Date('2026-12-05T09:00:00Z') });

    const { transaction } = await service.settle(USER, GROUP, 'rent', payment, idempotency);

    expect(update).toHaveBeenCalledWith(USER, GROUP, 'rent', {
      amount: '12100.00',
      percentage: null,
      roundBalanceTo: null,
      date: at.toISOString(),
      categoryId: 'housing',
      subcategoryId: null,
      note: 'ОСББ',
    });
    expect(transactions.update).toHaveBeenCalledWith(
      { id: 'rent', groupId: GROUP },
      { idempotencyKey: 'key-hash', idempotencyFingerprint: 'fingerprint' },
    );
    expect(transaction).toMatchObject({ idempotencyKey: 'key-hash', amount: '12100.00' });
    expect(push.transactionRecorded).toHaveBeenCalledWith(expect.objectContaining({ groupName: 'Home', amount: '12100.00' }));
  });

  it("keeps the date, category and note of what had happened, and doesn't announce it again", async () => {
    const { service, update, push } = serviceWith({
      date: new Date('2026-12-03T09:30:00Z'),
      categoryId: 'utilities',
      note: 'Rent',
    });

    await service.settle(USER, GROUP, 'rent', payment, idempotency);

    expect(update).toHaveBeenCalledWith(USER, GROUP, 'rent', { amount: '12100.00', percentage: null, roundBalanceTo: null });
    expect(push.transactionRecorded).not.toHaveBeenCalled();
  });
});
