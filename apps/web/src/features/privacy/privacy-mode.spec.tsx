import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import { AccountsTotal } from '@/features/accounts/accounts-total';
import type { Account } from '@/features/accounts/queries';
import type { Category } from '@/features/categories/queries';
import type { Transaction } from '@/features/transactions/queries';
import { TransactionList } from '@/features/transactions/transaction-list';
import { MONEY_COLORS } from '@/lib/money-colors';
import { queryKeys } from '@/lib/query-keys';
import { PRIVACY_STORAGE_KEY } from '@/stores/privacy-store';
import { RootStore } from '@/stores/root-store';
import { StoresProvider } from '@/stores/stores-context';
import { PrivacyToggle } from './privacy-toggle';

const groupId = '11111111-1111-4111-8111-111111111111';
const USD = 1;
const EUR = 2;

const account = (id: string, overrides: Partial<Account> = {}): Account => ({
  id,
  groupId,
  type: 'regular',
  name: id,
  currencyId: USD,
  isFavourite: false,
  icon: null,
  color: null,
  description: null,
  isIncludedInBalance: true,
  notificationBank: null,
  notificationCard: null,
  sortOrder: 0,
  archived: false,
  archivedAt: null,
  balance: '1250.40',
  plannedBalance: '1250.40',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const wallet = account('22222222-2222-4222-8222-222222222222', { name: 'Wallet' });
const euros = account('33333333-3333-4333-8333-333333333333', { name: 'Euro card', currencyId: EUR, balance: '80.00' });

const groceries: Category = {
  id: '44444444-4444-4444-8444-444444444444',
  groupId,
  parentId: null,
  type: 'expense',
  name: 'Groceries',
  icon: null,
  color: null,
  currencyId: null,
  sortOrder: 0,
  archived: false,
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const transaction = (id: string, overrides: Partial<Transaction>): Transaction => ({
  id,
  groupId,
  type: 'expense',
  date: '2026-10-12T10:00:00.000Z',
  amount: '312.75',
  currencyId: USD,
  accountId: wallet.id,
  categoryId: groceries.id,
  subcategoryId: null,
  toAccountId: null,
  destAmount: null,
  percentage: null,
  percentageBase: null,
  roundBalanceTo: null,
  percentageAsOf: null,
  destAmountAsOf: null,
  note: null,
  tagIds: [],
  recurringRuleId: null,
  recurrenceDate: null,
  isCustomized: false,
  source: null,
  createdAt: '2026-10-12T10:00:00.000Z',
  updatedAt: '2026-10-12T10:00:00.000Z',
  ...overrides,
});

const transactions = [
  transaction('55555555-5555-4555-8555-555555555555', { percentage: '10', percentageBase: '3127.50' }),
  // Between currencies, so the row shows what arrived as well.
  transaction('66666666-6666-4666-8666-666666666666', {
    type: 'transfer',
    categoryId: null,
    toAccountId: euros.id,
    amount: '100.00',
    destAmount: '92.17',
  }),
];

function renderWith(stores: RootStore, ui: ReactNode, { accounts = [wallet] }: { accounts?: Account[] } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  queryClient.setQueryData(queryKeys.accounts(groupId), accounts);
  queryClient.setQueryData(queryKeys.currencies, [
    { id: USD, code: 'USD', name: 'US dollar' },
    { id: EUR, code: 'EUR', name: 'Euro' },
  ]);
  queryClient.setQueryData(queryKeys.profile, { displayName: 'Me', startDayOfWeek: 1, mainCurrencyId: USD, language: 'en', exchangeRates: null, hidePushAmounts: false });

  return render(
    <StoresProvider stores={stores}>
      <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
    </StoresProvider>,
  );
}

// Any amount as it's written on screen: digits around a decimal mark.
const AMOUNT = /\d\.\d{2}/;

describe('Privacy mode', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('hides the total behind the eye in the header, and shows it again', () => {
    const stores = new RootStore();
    const { container } = renderWith(
      stores,
      <>
        <AccountsTotal groupId={groupId} />
        <PrivacyToggle />
      </>,
    );
    const toggle = screen.getByRole('button', { name: 'Hide amounts' });

    expect(container.textContent).toContain('$1,250.40');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);

    expect(container.textContent).toContain('$••••');
    expect(container.textContent).not.toMatch(AMOUNT);
    // The same name either way: what changes is whether it's pressed.
    expect(screen.getByRole('button', { name: 'Hide amounts' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(toggle);

    expect(container.textContent).toContain('$1,250.40');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
  });

  it('stays on for this device after a reload', () => {
    renderWith(new RootStore(), <PrivacyToggle />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));

    expect(localStorage.getItem(PRIVACY_STORAGE_KEY)).toBe('on');
    // A new store is what a reload starts with.
    expect(new RootStore().privacy.amountsHidden).toBe(true);
  });

  it('hides every amount in the transaction list, the converted one and a base of a percentage too', () => {
    const stores = new RootStore();
    stores.privacy.setAmountsHidden(true, { persist: false });
    const { container } = renderWith(
      stores,
      <TransactionList transactions={transactions} accounts={[wallet, euros]} categories={[groceries]} rules={[]} />,
    );

    expect(screen.getByText('Groceries')).toBeTruthy();
    expect(screen.getByText('Euro card')).toBeTruthy();
    expect(container.textContent).not.toMatch(AMOUNT);
    expect(container.textContent).toContain('$••••');
    expect(container.textContent).toContain('€••••');
    // A share is a proportion, not a sum: it stays.
    expect(container.textContent).toContain('10%');
  });

  it('shows a balance in debt with neither its minus nor its red', () => {
    const stores = new RootStore();
    const overdrawn = { ...wallet, balance: '-1250.40', plannedBalance: '-1250.40' };
    const { container } = renderWith(stores, <AccountsTotal groupId={groupId} />, { accounts: [overdrawn] });

    expect(screen.getByText('-$1,250.40').className).toContain(MONEY_COLORS.negative);

    act(() => stores.privacy.setAmountsHidden(true, { persist: false }));

    const total = screen.getByText('$••••');
    expect(container.textContent).not.toContain('-');
    for (const color of Object.values(MONEY_COLORS)) {
      expect(total.className).not.toContain(color);
    }
  });

  it("keeps a transaction's color: which way money went is not how much", () => {
    const stores = new RootStore();
    stores.privacy.setAmountsHidden(true, { persist: false });
    renderWith(
      stores,
      <TransactionList transactions={transactions} accounts={[wallet, euros]} categories={[groceries]} rules={[]} />,
    );

    const [expense, transfer] = screen.getAllByText('$••••');
    expect(expense.className).toContain(MONEY_COLORS.negative);
    expect(transfer.className).toContain(MONEY_COLORS.neutral);
  });

  it('shows the amounts in the list while it is off', () => {
    const { container } = renderWith(
      new RootStore(),
      <TransactionList transactions={transactions} accounts={[wallet, euros]} categories={[groceries]} rules={[]} />,
    );

    expect(container.textContent).toContain('312.75');
    expect(container.textContent).toContain('92.17');
    expect(container.textContent).not.toContain('••••');
  });
});
