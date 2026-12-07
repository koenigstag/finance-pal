import { move } from '@/lib/drag-reorder';
import { moneySign } from '@/lib/money';
import type { Account } from './queries';

// The sections the accounts page lists accounts under, in the order it shows them: everyday money
// first, then what's put aside; debts follow, split by who owes whom.
export const ACCOUNT_SECTIONS = ['regular', 'savings', 'owe', 'owed', 'settled'] as const;

export type AccountSectionKey = (typeof ACCOUNT_SECTIONS)[number];

// The kind of account each section holds, for telling which tab of the page it belongs on.
export const SECTION_TYPE = {
  regular: 'regular',
  savings: 'savings',
  owe: 'debt',
  owed: 'debt',
  settled: 'debt',
} as const satisfies Record<AccountSectionKey, Account['type']>;

export interface AccountSection {
  // Names the heading too: accounts.groups.<key>.
  key: AccountSectionKey;
  accounts: Account[];
}

/**
 * The section an account is listed under. A debt account's balance says who owes whom: below zero
 * the debt is yours, above it someone owes you, and at zero it is settled — still worth keeping,
 * but it has nothing to do with today.
 */
export function sectionOf(account: Account): AccountSectionKey {
  if (account.type !== 'debt') {
    return account.type;
  }
  const sign = moneySign(account.balance);
  return sign < 0 ? 'owe' : sign > 0 ? 'owed' : 'settled';
}

/**
 * The accounts under the sections the page shows them in, sections with nothing in them left out
 * and the order the accounts came in kept within each.
 */
export function accountSections(accounts: readonly Account[]): AccountSection[] {
  return ACCOUNT_SECTIONS.map((key) => ({ key, accounts: accounts.filter((account) => sectionOf(account) === key) })).filter(
    (section) => section.accounts.length > 0,
  );
}

/** The sections with one account moved among the others in its own section. */
export function moveInSection(
  sections: readonly AccountSection[],
  key: AccountSectionKey,
  from: number,
  to: number,
): AccountSection[] {
  return sections.map((section) => (section.key === key ? { ...section, accounts: move(section.accounts, from, to) } : section));
}

/**
 * Every account in the sections, section after section — the order a reorder is sent in, and the
 * one the page reads them back in.
 */
export function orderedIds(sections: readonly AccountSection[]): string[] {
  return sections.flatMap((section) => section.accounts.map((account) => account.id));
}
