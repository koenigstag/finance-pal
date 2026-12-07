import { UnprocessableEntityException } from '@nestjs/common';
import { receivingAccount, type ReceivingAccountLike } from './receiving-account';

const UAH = 1;
const USD = 2;
const codes: Record<number, string> = { [UAH]: 'UAH', [USD]: 'USD' };
const codeOf = (currencyId: number) => codes[currencyId];

const account = (id: string, extra: Partial<ReceivingAccountLike> = {}): ReceivingAccountLike => ({
  id,
  archived: false,
  currencyId: UAH,
  notificationBank: 'abank',
  notificationCard: null,
  ...extra,
});

const pick = (accounts: ReceivingAccountLike[], currency: string | null, card: string | null = null) =>
  receivingAccount(accounts, 'abank', { currency, card }, codeOf).id;

describe('receivingAccount', () => {
  it("is the account receiving the bank's notifications", () => {
    const accounts = [account('cash', { notificationBank: null }), account('card')];
    expect(pick(accounts, 'UAH')).toBe('card');
    // A notification naming no currency still has only one place to go.
    expect(pick(accounts, null)).toBe('card');
  });

  it('tells apart accounts of one bank by the currency the notification names', () => {
    const accounts = [account('uah'), account('usd', { currencyId: USD })];
    expect(pick(accounts, 'USD')).toBe('usd');
    expect(pick(accounts, 'UAH')).toBe('uah');
  });

  it('leaves archived accounts out', () => {
    expect(pick([account('old', { archived: true }), account('new')], 'UAH')).toBe('new');
  });

  it('asks for the setting when no account receives the bank', () => {
    expect(() => pick([account('cash', { notificationBank: null })], 'UAH')).toThrow(/choose one in the app/);
    expect(() => pick([account('old', { archived: true })], 'UAH')).toThrow(UnprocessableEntityException);
  });

  it('refuses a currency no receiving account is in, rather than recording it in another', () => {
    expect(() => pick([account('card')], 'USD')).toThrow(/is in USD, and no account receiving A-Bank notifications is/);
  });

  it('refuses to pick between accounts it cannot tell apart', () => {
    const accounts = [account('first'), account('second')];
    expect(() => pick(accounts, 'UAH')).toThrow(/2 accounts in UAH receive A-Bank notifications/);
    expect(() => pick([account('uah'), account('usd', { currencyId: USD })], null)).toThrow(/names no currency/);
  });

  it('tells apart accounts of one bank in one currency by the card', () => {
    const accounts = [account('debit', { notificationCard: '2705' }), account('credit', { notificationCard: '0928' })];
    // A bank printing the last two digits ("5*28"), and one printing four ("*0928").
    expect(pick(accounts, 'UAH', '28')).toBe('credit');
    expect(pick(accounts, 'UAH', '05')).toBe('debit');
    expect(pick(accounts, 'UAH', '0928')).toBe('credit');
    // Set to fewer digits than the bank prints.
    expect(pick([account('debit', { notificationCard: '05' }), account('credit', { notificationCard: '28' })], 'UAH', '0928')).toBe(
      'credit',
    );
  });

  it('gives the cards no account is set to to the one set to none', () => {
    const accounts = [account('payouts', { notificationCard: '2705' }), account('main')];
    expect(pick(accounts, 'UAH', '05')).toBe('payouts');
    expect(pick(accounts, 'UAH', '28')).toBe('main');
  });

  it("refuses a card that isn't the one the account is set to, rather than recording it there", () => {
    expect(() => pick([account('credit', { notificationCard: '0928' })], 'UAH', '05')).toThrow(
      /from the card ending 05, and none of the accounts in UAH receiving A-Bank notifications is set to it/,
    );
  });

  it('refuses to pick between accounts set alike, or a notification naming no card between two', () => {
    expect(() => pick([account('first'), account('second')], 'UAH', '28')).toThrow(/2 accounts in UAH .* take the card ending 28/);
    expect(() =>
      pick([account('first', { notificationCard: '1128' }), account('second', { notificationCard: '28' })], 'UAH', '28'),
    ).toThrow(/set each to its own card/);
    expect(() =>
      pick([account('debit', { notificationCard: '2705' }), account('credit', { notificationCard: '0928' })], 'UAH'),
    ).toThrow(/names no card to tell them apart/);
  });
});
