import { UnprocessableEntityException } from '@nestjs/common';
import { NOTIFICATION_BANK_NAMES, type NotificationBank } from '@ft/shared-contracts';

export interface ReceivingAccountLike {
  id: string;
  archived: boolean;
  currencyId: number;
  notificationBank: string | null;
  notificationCard: string | null;
}

/** What a notification says that tells the bank's accounts apart. */
export interface NotificationSource {
  currency: string | null;
  card: string | null;
}

/**
 * The account a bank's notification is recorded on: the one set to receive that bank's
 * notifications. A bank with accounts in several currencies, a UAH card and a USD one, has one
 * receiving each, told apart by the currency the notification names. Two in one currency, a debit
 * card and a credit card, are told apart by the card: an account set to the card's last digits
 * takes its notifications, one set to another card's doesn't, and one set to none takes any card's.
 * Anything less certain is refused rather than picked: money recorded on the wrong account looks
 * right until the balances don't match.
 */
export function receivingAccount<T extends ReceivingAccountLike>(
  accounts: readonly T[],
  bank: NotificationBank,
  { currency, card }: NotificationSource,
  currencyCodeOf: (currencyId: number) => string,
): T {
  const bankName = NOTIFICATION_BANK_NAMES[bank];
  const receiving = accounts.filter((account) => account.notificationBank === bank && !account.archived);
  if (receiving.length === 0) {
    throw new UnprocessableEntityException(
      `No account receives ${bankName} notifications: choose one in the app, in that account's settings`,
    );
  }

  const inCurrency =
    currency === null ? receiving : receiving.filter((account) => currencyCodeOf(account.currencyId) === currency);
  if (inCurrency.length === 0) {
    throw new UnprocessableEntityException(
      `The notification is in ${currency}, and no account receiving ${bankName} notifications is`,
    );
  }

  const candidates = card === null ? inCurrency : forCard(inCurrency, card);
  if (candidates.length === 1) {
    return candidates[0];
  }
  const accountsOf = `${currency === null ? '' : ` in ${currency}`} receiving ${bankName} notifications`;
  if (candidates.length === 0) {
    throw new UnprocessableEntityException(
      `The notification is from the card ending ${card}, and none of the accounts${accountsOf} is set to it`,
    );
  }
  if (card !== null) {
    throw new UnprocessableEntityException(
      `${candidates.length} accounts${accountsOf} take the card ending ${card}: set each to its own card`,
    );
  }
  throw new UnprocessableEntityException(
    currency === null
      ? `${candidates.length} accounts receive ${bankName} notifications, and this one names no currency to tell them apart`
      : `${candidates.length} accounts in ${currency} receive ${bankName} notifications, and this one names no card to tell them apart; keep the setting on one of them`,
  );
}

// The accounts that take a card's notifications: those set to it, or else those set to no card.
function forCard<T extends ReceivingAccountLike>(accounts: readonly T[], card: string): T[] {
  const setToIt = accounts.filter((account) => account.notificationCard !== null && sameCard(account.notificationCard, card));
  return setToIt.length > 0 ? setToIt : accounts.filter((account) => account.notificationCard === null);
}

// One card, by as many of its last digits as each knows: "0928" is "28" of a bank printing two.
function sameCard(digits: string, printed: string): boolean {
  return digits.endsWith(printed) || printed.endsWith(digits);
}
