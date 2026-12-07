import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineAbilityFor, type MemberRole } from '@ft/shared-contracts';
import '@/i18n';
import type { Account } from '@/features/accounts/queries';
import type { Category } from '@/features/categories/queries';
import { GroupScopeContext } from '@/features/groups/group-context';
import { api } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { rootStore } from '@/stores/root-store';
import { BudgetPage } from './budget-page';
import type { Budget, BudgetTotals } from './queries';

const groupId = '11111111-1111-4111-8111-111111111111';
const UAH = 1;
const USD = 2;

const category = (id: string, name: string, type: Category['type'], sortOrder: number): Category => ({
  id,
  currencyId: null,
  groupId,
  parentId: null,
  type,
  name,
  icon: null,
  color: null,
  sortOrder,
  archived: false,
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});
const categories = [
  category('groceries', 'Groceries', 'expense', 0),
  category('cafe', 'Cafe', 'expense', 1),
  category('salary', 'Salary', 'income', 0),
];
const piggy = {
  id: 'piggy',
  groupId,
  type: 'savings',
  name: 'Piggy bank',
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
  balance: '80.00',
  plannedBalance: '80.00',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} satisfies Account;

const line = (id: string, target: { categoryId?: string; accountId?: string }, amount: string, currencyId: number): Budget => ({
  id,
  groupId,
  month: '2026-10',
  categoryId: target.categoryId ?? null,
  accountId: target.accountId ?? null,
  amount,
  currencyId,
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
});
const october = {
  lines: [
    line('l1', { categoryId: 'groceries' }, '15000.00', UAH),
    line('l2', { accountId: 'piggy' }, '200.00', USD),
    line('l3', { categoryId: 'salary' }, '35000.00', UAH),
  ],
  totals: {
    categories: [
      { categoryId: 'groceries', type: 'expense', currencyId: UAH, recorded: '1300.00', planned: '800.00' },
      { categoryId: 'cafe', type: 'expense', currencyId: UAH, recorded: '500.00', planned: '0' },
    ],
    accounts: [{ accountId: 'piggy', recorded: '80.00', planned: '0' }],
  } satisfies BudgetTotals,
};
const nothing = { lines: [] as Budget[], totals: { categories: [], accounts: [] } as BudgetTotals };
// The summer before, out of sight of the months on screen: what an amount is suggested from.
const cafeIn = (recorded: string) => ({
  lines: [] as Budget[],
  totals: { categories: [{ categoryId: 'cafe', type: 'expense', currencyId: UAH, recorded, planned: '0' }], accounts: [] } satisfies BudgetTotals,
});
const seeded: Record<string, { lines: Budget[]; totals: BudgetTotals }> = {
  '2026-07': cafeIn('300.00'),
  '2026-08': cafeIn('600.00'),
  '2026-10': october,
};

// Seeded rather than fetched: the page's arithmetic and what it offers is the point here. `months`
// are the ones with a budget to copy from, latest first; none, unless it says so.
const wrapper = (month: string, role: MemberRole = 'owner', months: string[] = []) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  queryClient.setQueryData(queryKeys.profile, { displayName: 'Me', startDayOfWeek: 1, mainCurrencyId: UAH, language: 'en', exchangeRates: null });
  queryClient.setQueryData(queryKeys.currencies, [
    { id: UAH, code: 'UAH', name: 'Hryvnia', symbol: '₴' },
    { id: USD, code: 'USD', name: 'Dollar', symbol: '$' },
  ]);
  queryClient.setQueryData(queryKeys.exchangeRates, {
    base: 'UAH',
    rates: { USD: '41' },
    publishedOn: '2026-10-12',
    provider: 'test',
    attribution: null,
  });
  queryClient.setQueryData(queryKeys.allCategories(groupId), categories);
  queryClient.setQueryData(queryKeys.allAccounts(groupId), [piggy]);
  for (const key of ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']) {
    const data = seeded[key] ?? nothing;
    queryClient.setQueryData(queryKeys.budgetLines(groupId, key), data.lines);
    queryClient.setQueryData(queryKeys.budgetTotals(groupId, key), data.totals);
  }
  queryClient.setQueryData(queryKeys.budgetMonths(groupId), months);
  const group = { id: groupId, name: 'Home', ownerId: 'u1', archivedAt: null, role };
  const scope = { group, ability: defineAbilityFor({ role, archived: false }) };

  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/g/${groupId}/budget?month=${month}`]}>
        <GroupScopeContext.Provider value={scope}>{children}</GroupScopeContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe('BudgetPage', () => {
  it('shows each line against what was recorded and planned', () => {
    render(<BudgetPage />, { wrapper: wrapper('2026-10') });

    expect(screen.getByText('Groceries')).toBeTruthy();
    expect(screen.getByText('₴1,300.00')).toBeTruthy();
    expect(screen.getByText('of ₴15,000.00')).toBeTruthy();
    // 15 000 less the 1 300 recorded and the 800 still planned.
    expect(screen.getByText('₴12,900.00 left')).toBeTruthy();
    expect(screen.getByText('₴800.00 planned')).toBeTruthy();
    // The savings line, in the account's currency.
    expect(screen.getByText('Piggy bank')).toBeTruthy();
    expect(screen.getByText('$120.00 to go')).toBeTruthy();
  });

  it('shows what the budgeted income leaves once everything else budgeted is taken out', () => {
    render(<BudgetPage />, { wrapper: wrapper('2026-10') });

    // 35 000 of salary less 15 000 of groceries and 200 USD (at 41) for the piggy bank.
    expect(screen.getByText('Available to budget').parentElement?.textContent).toContain('₴11,800.00');
  });

  it('folds the categories outside the budget into one row, which opens to list them', () => {
    render(<BudgetPage />, { wrapper: wrapper('2026-10') });

    const fold = screen.getByRole('button', { name: /Not in budget/ });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(fold.textContent).toContain('₴500.00');
    expect(screen.queryByText('Cafe')).toBeNull();

    fireEvent.click(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Cafe')).toBeTruthy();
  });

  it('offers what the months before had as the amount for a category taken into the budget', () => {
    render(<BudgetPage />, { wrapper: wrapper('2026-10') });

    fireEvent.click(screen.getByRole('button', { name: /Not in budget/ }));
    fireEvent.click(screen.getByRole('button', { name: /Cafe/ }));

    // Nothing in September, so no last month to offer: 300 in July and 600 in August, over three months.
    expect(screen.queryByRole('button', { name: /Last month/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '3-month average: ₴300.00' }));
    expect((screen.getByLabelText('Amount (UAH)') as HTMLInputElement).value).toBe('300');
  });

  it('hides every amount with amounts hidden, and keeps the lines', () => {
    rootStore.privacy.setAmountsHidden(true, { persist: false });
    try {
      const { container } = render(<BudgetPage />, { wrapper: wrapper('2026-10') });

      expect(screen.getByText('Groceries')).toBeTruthy();
      // Every line reads the same now, which is the point.
      expect(screen.getAllByText('of ₴••••').length).toBeGreaterThan(1);
      expect(screen.getAllByText('₴•••• left').length).toBeGreaterThan(0);
      expect(screen.getByText('$•••• to go')).toBeTruthy();
      expect(screen.getByText('Available to budget').parentElement?.textContent).toContain('₴••••');
      expect(container.textContent).not.toMatch(/\d\.\d{2}/);
    } finally {
      rootStore.privacy.setAmountsHidden(false, { persist: false });
    }
  });

  it('starts a month nobody budgeted empty, offering to add', () => {
    render(<BudgetPage />, { wrapper: wrapper('2026-11') });

    expect(screen.getAllByText('Nothing budgeted this month').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Add to budget' }).length).toBeGreaterThan(0);
  });

  it('offers nothing to change to a viewer', () => {
    render(<BudgetPage />, { wrapper: wrapper('2026-11', 'viewer', ['2026-10']) });

    expect(screen.queryByRole('button', { name: 'Add to budget' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy a budget' })).toBeNull();
    expect(screen.getAllByText('Nobody has set a budget for this month.').length).toBeGreaterThan(0);
  });

  describe('a month nobody budgeted, after one somebody did', () => {
    const copy = vi.spyOn(api.budgets, 'copy');
    // What a copy refetches, which would otherwise go looking for a server.
    const list = vi.spyOn(api.budgets, 'list');
    const totals = vi.spyOn(api.budgets, 'totals');
    const months = vi.spyOn(api.budgets, 'months');

    afterEach(() => {
      for (const spy of [copy, list, totals, months]) {
        spy.mockReset();
      }
    });

    // The panel on screen comes before the next month's, waiting to the side.
    const openMenu = () => fireEvent.keyDown(screen.getAllByRole('button', { name: 'Copy a budget' })[0], { key: 'Enter' });

    it('offers the months there is a budget in, naming the year of one in another', () => {
      render(<BudgetPage />, { wrapper: wrapper('2026-11', 'owner', ['2026-10', '2025-12']) });

      openMenu();

      expect(screen.getByRole('menu').textContent).toContain('From which month');
      expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['October', 'December 2025']);
    });

    it('copies the month picked into the month on screen', async () => {
      copy.mockResolvedValue({ status: 201, body: october.lines.map((budget) => ({ ...budget, month: '2026-11' })) } as never);
      list.mockResolvedValue({ status: 200, body: [] } as never);
      totals.mockResolvedValue({ status: 200, body: nothing.totals } as never);
      months.mockResolvedValue({ status: 200, body: ['2026-11', '2026-10', '2025-12'] } as never);
      render(<BudgetPage />, { wrapper: wrapper('2026-11', 'owner', ['2026-10', '2025-12']) });

      openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'December 2025' }));

      await waitFor(() => expect(copy).toHaveBeenCalled());
      expect(copy.mock.calls[0][0]).toMatchObject({ params: { groupId }, body: { from: '2025-12', to: '2026-11' } });
    });

    it('offers only to add when no month has a budget', () => {
      render(<BudgetPage />, { wrapper: wrapper('2026-11') });

      expect(screen.queryByRole('button', { name: 'Copy a budget' })).toBeNull();
      expect(screen.getAllByRole('button', { name: 'Add to budget' }).length).toBeGreaterThan(0);
    });

    describe('still ahead', () => {
      // Only the clock: the queries' own timers stay real.
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 9, 15, 12));
      });
      afterEach(() => vi.useRealTimers());

      it('says the month before will carry into it on its own', () => {
        render(<BudgetPage />, { wrapper: wrapper('2026-11', 'owner', ['2026-10']) });

        expect(
          screen.getAllByText(
            'When the month begins, the October budget carries into it on its own: spending limits at the 3-month average, the rest as it is.',
          ).length,
        ).toBeGreaterThan(0);
      });

      it('says nothing of it when the month before has no budget to carry', () => {
        render(<BudgetPage />, { wrapper: wrapper('2026-11', 'owner', ['2025-12']) });

        expect(screen.getAllByRole('button', { name: 'Copy a budget' }).length).toBeGreaterThan(0);
        expect(screen.queryByText(/carries into it on its own/)).toBeNull();
      });
    });
  });
});
