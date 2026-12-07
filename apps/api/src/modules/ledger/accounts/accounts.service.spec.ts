import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { FindOperator, Repository } from 'typeorm';
import type { Account, AccountTarget, Budget, RecurringRule, Transaction } from '@ft/api-database';
import { defineAbilityFor, type MemberRole } from '@ft/shared-contracts';
import type { AbilityFactory } from '../../_core/authz/ability.factory';
import type { RealtimeEmitterService } from '../../realtime/realtime-emitter.service';
import { AccountsService } from './accounts.service';

// The decorator wants a registered data source; these tests have none, and nothing here depends on
// a real transaction.
jest.mock('typeorm-transactional', () => ({ Transactional: () => () => undefined }));

const GROUP = '00000000-0000-4000-8000-000000000001';
const OTHER_GROUP = '00000000-0000-4000-8000-000000000009';
const USER = '00000000-0000-4000-8000-000000000002';

const account = (id: string, sortOrder: number, fields: Partial<Account> = {}): Account =>
  ({ id, groupId: GROUP, name: id, type: 'regular', sortOrder, cachedBalance: '0.00', ...fields }) as Account;

/** A service over these accounts, as the group's member in the role given. */
function makeService(rows: Account[], role: MemberRole = 'member') {
  // A where clause as the service writes them: plain values, and In(...) for a list of ids.
  const matches = (row: Account, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => {
      const actual = row[key as keyof Account];
      return value && typeof value === 'object' && 'value' in value
        ? ((value as FindOperator<unknown[]>).value as unknown[]).includes(actual)
        : actual === value;
    });
  const accounts = {
    find: async ({ where }: { where: Record<string, unknown> }) => rows.filter((row) => matches(row, where)).map((row) => ({ ...row })),
    findOneBy: async (where: Record<string, unknown>) => rows.find((row) => matches(row, where)) ?? null,
    maximum: async (column: keyof Account, where: Record<string, unknown>) => {
      const values = rows.filter((row) => matches(row, where)).map((row) => row[column] as number);
      return values.length === 0 ? null : Math.max(...values);
    },
    create: (input: Partial<Account>) => ({ ...input, id: 'new', cachedBalance: '0.00' }) as Account,
    save: async (input: Account) => {
      rows.push(input);
      return input;
    },
    update: jest.fn(async (where: Record<string, unknown>, changes: Partial<Account>) => {
      rows.filter((row) => matches(row, where)).forEach((row) => Object.assign(row, changes));
    }),
    // The balances read beside them: these tests are about where the accounts sit, not what they hold.
    query: async (_sql: string, [ids]: [string[]]) => ids.map((id) => ({ id, balance: '0.00' })),
  };
  const abilities = {
    forGroup: async () => ({ ability: defineAbilityFor({ role, archived: false }), groupName: 'Home' }),
  } as unknown as AbilityFactory;
  const realtime = { emitToGroup: jest.fn() };

  const service = new AccountsService(
    accounts as unknown as Repository<Account>,
    {} as Repository<AccountTarget>,
    {} as Repository<Transaction>,
    {} as Repository<RecurringRule>,
    {} as Repository<Budget>,
    abilities,
    realtime as unknown as RealtimeEmitterService,
  );
  const order = () => [...rows].filter((row) => row.groupId === GROUP).sort((a, b) => a.sortOrder - b.sortOrder).map((row) => row.id);
  return { service, rows, order, update: accounts.update, emit: realtime.emitToGroup };
}

describe('AccountsService: putting accounts in order', () => {
  it('numbers them in the order given, and says so once', async () => {
    const { service, order, emit } = makeService([account('cash', 0), account('card', 1), account('jar', 2)]);

    const result = await service.reorder(USER, GROUP, ['jar', 'cash', 'card']);

    expect(order()).toEqual(['jar', 'cash', 'card']);
    expect(result.map(({ account: { id, sortOrder } }) => ({ id, sortOrder }))).toEqual([
      { id: 'jar', sortOrder: 0 },
      { id: 'cash', sortOrder: 1 },
      { id: 'card', sortOrder: 2 },
    ]);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(GROUP, { resourceType: 'Account', resourceId: 'jar', action: 'reordered', groupId: GROUP });
  });

  it('writes only the accounts that moved, and announces nothing when none did', async () => {
    const { service, update, emit } = makeService([account('cash', 0), account('card', 1)]);

    await service.reorder(USER, GROUP, ['cash', 'card']);

    expect(update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('refuses an account named twice, or one that is not the group’s', async () => {
    const { service, update } = makeService([account('cash', 0), account('card', 1), account('theirs', 0, { groupId: OTHER_GROUP })]);

    await expect(service.reorder(USER, GROUP, ['cash', 'card', 'cash'])).rejects.toThrow(BadRequestException);
    await expect(service.reorder(USER, GROUP, ['card', 'theirs'])).rejects.toThrow(NotFoundException);
    expect(update).not.toHaveBeenCalled();
  });

  it('is for those who may change the accounts', async () => {
    const { service } = makeService([account('cash', 0), account('card', 1)], 'viewer');
    await expect(service.reorder(USER, GROUP, ['card', 'cash'])).rejects.toThrow(ForbiddenException);
  });
});

describe('AccountsService: where a new account goes', () => {
  it('goes last, after archived accounts too, so it is tied with none', async () => {
    const { service } = makeService([
      account('cash', 0),
      account('card', 1),
      account('old', 4, { archived: true }),
      account('theirs', 9, { groupId: OTHER_GROUP }),
    ]);
    const { account: created } = await service.create(USER, GROUP, { name: 'Jar', currencyId: 1 });
    expect(created.sortOrder).toBe(5);
  });

  it('starts the count in a group that has none yet', async () => {
    const { service } = makeService([]);
    const { account: created } = await service.create(USER, GROUP, { name: 'Cash', currencyId: 1 });
    expect(created.sortOrder).toBe(0);
  });

  it('goes where it is told to, when it is', async () => {
    const { service } = makeService([account('cash', 0), account('card', 1)]);
    const { account: created } = await service.create(USER, GROUP, { name: 'Jar', currencyId: 1, sortOrder: 0 });
    expect(created.sortOrder).toBe(0);
  });
});
