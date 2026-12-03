import type { Repository } from 'typeorm';
import type { Transaction } from '@ft/api-database';
import type { TransactionsService } from '../ledger/transactions/transactions.service';
import type { ExternalLookupService } from './external-lookup.service';
import { ExternalTransactionsService } from './external-transactions.service';
import { hashIdempotencyKey, movementFingerprint } from './idempotency';
import type { PaymentCandidate } from './payment-match';

const apiKey = { id: 'key-1', userId: 'user-1', groupId: 'group-1', scopes: ['transactions:create'], name: 'iPhone' };
const card = { id: 'card', name: 'Card', archived: false, isFavourite: true, currencyId: 1 };
const savings = { id: 'savings', name: 'Savings', archived: false, isFavourite: false, currencyId: 1 };
const housing = { id: 'housing', name: 'Housing', archived: false, type: 'expense', parentId: null };

function serviceWith(candidates: PaymentCandidate[] = []) {
  const transactions = {
    create: jest.fn().mockResolvedValue({ transaction: { id: 'new' }, tagIds: [] }),
    settle: jest.fn().mockImplementation(async (_user, _group, id: string) => ({ transaction: { id }, tagIds: [] })),
  };
  const lookup = {
    accountsOf: jest.fn().mockResolvedValue([card, savings]),
    categoriesOf: jest.fn().mockResolvedValue([housing]),
  };
  const stored = {
    query: jest.fn().mockResolvedValue([]),
    // No earlier request with the key.
    findOne: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockResolvedValue(candidates),
  };
  const service = new ExternalTransactionsService(
    transactions as unknown as TransactionsService,
    lookup as unknown as ExternalLookupService,
    stored as unknown as Repository<Transaction>,
  );
  return { service, transactions, stored };
}

const rent: PaymentCandidate = {
  id: 'rent',
  // Planned for two days on.
  date: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
  amount: '12000.00',
  categoryId: 'housing',
  recurringRuleId: 'rule',
};
const body = { type: 'expense' as const, amount: '12000.00', accountId: 'card', note: 'ОСББ', categoryId: 'housing' };

describe('ExternalTransactionsService.create, settling what is already in the app', () => {
  it('records a payment onto the one planned for it, keeping the idempotency key', async () => {
    const { service, transactions } = serviceWith([rent]);

    const result = await service.create(apiKey, body, 'notification:abank:text', { settle: true });

    expect(result).toEqual({ transaction: { id: 'rent' }, replayed: false, settled: true });
    expect(transactions.create).not.toHaveBeenCalled();
    const [userId, groupId, id, payment, idempotency] = transactions.settle.mock.calls[0];
    expect([userId, groupId, id]).toEqual(['user-1', 'group-1', 'rent']);
    expect(payment).toEqual({
      at: expect.any(Date),
      amount: '12000.00',
      categoryId: 'housing',
      subcategoryId: null,
      note: 'ОСББ',
    });
    expect(idempotency).toEqual({ key: hashIdempotencyKey('notification:abank:text'), fingerprint: movementFingerprint(body) });
  });

  it('looks only on the payment’s account, at its type, among what no notification recorded, locking them', async () => {
    const { service, stored } = serviceWith();

    await service.create(apiKey, body, 'key', { settle: true });

    const [{ where, lock }] = stored.find.mock.calls[0];
    expect(where).toMatchObject({ groupId: 'group-1', accountId: 'card', type: 'expense' });
    expect(where.idempotencyKey).toBeDefined();
    expect(lock).toEqual({ mode: 'pessimistic_write' });
  });

  it('records a payment of its own when nothing in the app is it', async () => {
    const { service, transactions } = serviceWith([{ ...rent, amount: '9000.00' }]);

    const result = await service.create(apiKey, body, 'key', { settle: true });

    expect(result).toEqual({ transaction: { id: 'new' }, replayed: false, settled: false });
    expect(transactions.settle).not.toHaveBeenCalled();
    expect(transactions.create).toHaveBeenCalled();
  });

  it('settles nothing unless asked to, or without a key to keep', async () => {
    const asked = serviceWith([rent]);
    await asked.service.create(apiKey, body, 'key');
    expect(asked.stored.find).not.toHaveBeenCalled();

    const keyless = serviceWith([rent]);
    await keyless.service.create(apiKey, body, undefined, { settle: true });
    expect(keyless.stored.find).not.toHaveBeenCalled();
    expect(keyless.transactions.create).toHaveBeenCalled();
  });

  it('never settles a transfer', async () => {
    const { service, stored } = serviceWith([rent]);

    await service.create(apiKey, { type: 'transfer', amount: '12000.00', accountId: 'card', toAccountId: 'savings' }, 'key', {
      settle: true,
    });

    expect(stored.find).not.toHaveBeenCalled();
  });

  it('answers a repeat with what the first one settled, settling nothing again', async () => {
    const { service, stored, transactions } = serviceWith([rent]);
    const settled = { id: 'rent', idempotencyFingerprint: movementFingerprint(body) };
    stored.findOne.mockResolvedValue(settled);

    const result = await service.create(apiKey, body, 'key', { settle: true });

    expect(result).toEqual({ transaction: settled, replayed: true, settled: false });
    expect(transactions.settle).not.toHaveBeenCalled();
  });
});
