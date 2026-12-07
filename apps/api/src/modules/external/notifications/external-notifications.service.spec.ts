import { Logger, UnprocessableEntityException } from '@nestjs/common';
import { CurrencyCodes, type ExternalLookupService } from '../external-lookup.service';
import type { ExternalTransactionsService } from '../external-transactions.service';
import { ExternalNotificationsService, notificationKey } from './external-notifications.service';
import { NOTIFICATION_PARSERS } from './notification-parsers';
import type { RuleCategoryLike, RuleLike } from './category-by-rules';
import type { ReceivingAccountLike } from './receiving-account';

jest.mock('./notification-parsers', () => ({ NOTIFICATION_PARSERS: { abank: jest.fn() } }));
const parse = NOTIFICATION_PARSERS.abank as jest.Mock;

const apiKey = { id: 'key-1', userId: 'user-1', groupId: 'group-1', scopes: ['transactions:create'], name: 'iPhone' };
const card: ReceivingAccountLike = { id: 'card', archived: false, currencyId: 1, notificationBank: 'abank', notificationCard: null };

function serviceWith(accounts: ReceivingAccountLike[] = [card], rules: RuleLike[] = [], categories: RuleCategoryLike[] = []) {
  const create = jest.fn().mockResolvedValue({ transaction: { id: 'transaction-1' }, replayed: false, settled: false });
  const lookup = {
    accountsOf: jest.fn().mockResolvedValue(accounts),
    categoryRulesOf: jest.fn().mockResolvedValue(rules),
    categoriesOf: jest.fn().mockResolvedValue(categories),
    currencyCodes: jest.fn().mockResolvedValue(new CurrencyCodes(new Map([[1, 'UAH']]))),
  };
  const service = new ExternalNotificationsService(
    { create } as unknown as ExternalTransactionsService,
    lookup as unknown as ExternalLookupService,
  );
  return { service, create, lookup };
}

describe('ExternalNotificationsService', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    parse.mockReset();
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => warn.mockRestore());

  it('records a payment on the account receiving the bank, keyed by the text', async () => {
    parse.mockReturnValue({ kind: 'movement', type: 'expense', amount: '125.50', currency: 'UAH', counterparty: 'Сільпо' , card: null });
    const { service, create } = serviceWith();

    const result = await service.forward(apiKey, { type: 'abank', text: 'Покупка 125,50 UAH Сільпо' });

    expect(result).toEqual({ recorded: true, transaction: { id: 'transaction-1' }, replayed: false });
    expect(create).toHaveBeenCalledWith(
      apiKey,
      { type: 'expense', amount: '125.50', accountId: 'card', note: 'Сільпо' },
      notificationKey('abank', 'Покупка 125,50 UAH Сільпо'),
      { settle: true },
    );
  });

  it("records a payment on the account set to the notification's card", async () => {
    parse.mockReturnValue({ kind: 'movement', type: 'expense', amount: '116', currency: 'UAH', counterparty: 'Таксі. Uklon', card: '28' });
    const { service, create } = serviceWith([
      { ...card, id: 'payouts', notificationCard: '2705' },
      { ...card, id: 'credit', notificationCard: '0928' },
    ]);

    await service.forward(apiKey, { type: 'abank', text: '-116₴ Таксі. Uklon 5*28 14:44 Бал. 1 337.10₴' });

    expect(create).toHaveBeenCalledWith(apiKey, expect.objectContaining({ accountId: 'credit' }), expect.any(String), { settle: true });
  });

  it('logs which transaction already in the app took the payment, without the text', async () => {
    parse.mockReturnValue({ kind: 'movement', type: 'expense', amount: '12000.00', currency: 'UAH', counterparty: 'ОСББ' , card: null });
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { service, create } = serviceWith();
    create.mockResolvedValue({ transaction: { id: 'rent' }, replayed: false, settled: true });

    const result = await service.forward(apiKey, { type: 'abank', text: '-12 000.00 ₴ ОСББ' });

    expect(result).toEqual({ recorded: true, transaction: { id: 'rent' }, replayed: false });
    expect(log).toHaveBeenCalledWith('Recorded abank notification (key key-1) onto transaction rent, already in the app');
    expect(log.mock.calls.flat().join(' ')).not.toContain('ОСББ');
    log.mockRestore();
  });

  it("files the payment by the group's category rules, going by the shop's name", async () => {
    parse.mockReturnValue({ kind: 'movement', type: 'expense', amount: '120.00', currency: 'UAH', counterparty: 'UKLON' , card: null });
    const transport = { id: 'transport', type: 'expense', parentId: null, archived: false };
    const taxi = { id: 'taxi', type: 'expense', parentId: 'transport', archived: false };
    const { service, create } = serviceWith([card], [{ pattern: 'Uklon', categoryId: 'taxi', createdAt: new Date(0) }], [transport, taxi]);

    await service.forward(apiKey, { type: 'abank', text: '-120.00 ₴ UKLON' });

    expect(create.mock.calls[0][1]).toEqual({
      type: 'expense',
      amount: '120.00',
      accountId: 'card',
      note: 'UKLON',
      categoryId: 'transport',
      subcategoryId: 'taxi',
    });
  });

  it('leaves the note out when the bank names nobody', async () => {
    parse.mockReturnValue({ kind: 'movement', type: 'income', amount: '500', currency: null, counterparty: null , card: null });
    const { service, create } = serviceWith();

    await service.forward(apiKey, { type: 'abank', text: 'Зарахування 500 UAH' });

    expect(create.mock.calls[0][1]).toEqual({ type: 'income', amount: '500', accountId: 'card', note: undefined });
  });

  it('records nothing for a notification that moves no money, and logs why without the text', async () => {
    parse.mockReturnValue({ kind: 'skip', reason: 'A one-time code' });
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { service, create, lookup } = serviceWith();

    await expect(service.forward(apiKey, { type: 'abank', text: 'Код: 1234' })).resolves.toEqual({
      recorded: false,
      reason: 'A one-time code',
    });
    expect(lookup.accountsOf).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('Skipped abank notification (key key-1): A one-time code');
    expect(log.mock.calls.flat().join(' ')).not.toContain('1234');
    log.mockRestore();
  });

  it('refuses text it cannot read, naming the bank', async () => {
    parse.mockReturnValue(null);
    const { service, create } = serviceWith();

    const forwarding = service.forward(apiKey, { type: 'abank', text: 'Something new' });
    await expect(forwarding).rejects.toThrow(UnprocessableEntityException);
    await expect(forwarding).rejects.toThrow(/A-Bank notification/);
    expect(create).not.toHaveBeenCalled();
  });

  it('logs the whole text it cannot read, line breaks visible, so the parser can be taught it', async () => {
    parse.mockReturnValue(null);
    const { service } = serviceWith();

    await expect(service.forward(apiKey, { type: 'abank', text: '🛒 -1 ₴\nАТБ' })).rejects.toThrow();
    expect(warn).toHaveBeenCalledWith('Unread abank notification (key key-1): "🛒 -1 ₴\\nАТБ"');
  });

  it('never logs a text it reads', async () => {
    parse.mockReturnValue({ kind: 'movement', type: 'expense', amount: '1', currency: 'UAH', counterparty: null , card: null });
    const { service } = serviceWith();

    await service.forward(apiKey, { type: 'abank', text: 'Покупка 1 UAH' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('refuses a payment when no account receives the bank', async () => {
    parse.mockReturnValue({ kind: 'movement', type: 'expense', amount: '1', currency: 'UAH', counterparty: null , card: null });
    const { service, create } = serviceWith([{ ...card, notificationBank: null }]);

    await expect(service.forward(apiKey, { type: 'abank', text: 'Покупка 1 UAH' })).rejects.toThrow(/No account receives/);
    expect(create).not.toHaveBeenCalled();
    // The reason reaches the log, the text doesn't.
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^Unrecorded abank notification \(key key-1\): No account receives/));
    expect(warn.mock.calls.flat().join(' ')).not.toContain('Покупка');
  });
});

describe('notificationKey', () => {
  it('is the same for a copy that differs only in line endings or surrounding space', () => {
    expect(notificationKey('abank', 'Покупка\r\nБаланс 10 UAH ')).toBe(notificationKey('abank', 'Покупка\nБаланс 10 UAH'));
  });

  it("keeps apart different banks' texts and keys clients choose themselves", () => {
    expect(notificationKey('abank', 'text')).toBe('notification:abank:text');
  });
});
