import { z } from 'zod';

// Banks whose notifications the external API can read (POST /notifications), by the id a
// request gives as its `type`. An account says which of them it receives, so a forwarded
// notification needs no account of its own. A bank joins this list together with its parser.
export const NOTIFICATION_BANKS = ['abank', 'privatbank', 'raiffeisen'] as const;
export type NotificationBank = (typeof NOTIFICATION_BANKS)[number];

export const notificationBankSchema = z.enum(NOTIFICATION_BANKS);

// The card an account receives a bank's notifications for, by its last digits ("0928"): what tells
// apart two accounts of one bank in one currency, a debit card and a credit card. The banks print
// two of them ("5*28") or four ("*0928"); an account matches either.
export const notificationCardSchema = z.string().regex(/^\d{2,4}$/, "the card's last 2 to 4 digits");

// As the banks write their own names, in every language.
export const NOTIFICATION_BANK_NAMES: Record<NotificationBank, string> = {
  abank: 'A-Bank',
  privatbank: 'PrivatBank',
  raiffeisen: 'Raiffeisen Bank',
};
