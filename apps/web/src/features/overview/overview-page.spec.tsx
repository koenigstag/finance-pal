import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineAbilityFor } from '@ft/shared-contracts';
import '@/i18n';
import type { Account } from '@/features/accounts/queries';
import type { Category } from '@/features/categories/queries';
import { GroupScopeContext } from '@/features/groups/group-context';
import { queryKeys } from '@/lib/query-keys';
import { RootStore } from '@/stores/root-store';
import { StoresProvider } from '@/stores/stores-context';
import { OverviewPage } from './overview-page';
import type { OverviewDays } from './queries';

const groupId = '11111111-1111-4111-8111-111111111111';
const UAH = 1;

const category = (id: string, name: string, type: Category['type']): Category => ({
  id,
  currencyId: null,
  groupId,
  parentId: null,
  type,
  name,
  icon: null,
  color: null,
  sortOrder: 0,
  archived: false,
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});
const categories = [
  category('groceries', 'Groceries', 'expense'),
  category('cafe', 'Cafe', 'expense'),
  category('transport', 'Transport', 'expense'),
  category('gifts', 'Gifts', 'expense'),
  category('salary', 'Salary', 'income'),
];
const loan = {
  id: 'loan',
  groupId,
  type: 'debt',
  name: 'Loan',
  currencyId: UAH,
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
  balance: '0.00',
  plannedBalance: '0.00',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} satisfies Account;

const card = {
  ...loan,
  id: 'card',
  type: 'regular',
  name: 'Card',
  sortOrder: 1,
  balance: '20000.00',
  plannedBalance: '19200.00',
} satisfies Account;

const spent = (day: string, amount: string, target: { categoryId?: string; accountId?: string } = {}): OverviewDays[number] => ({
  day: `2026-10-${day}`,
  type: 'expense',
  categoryId: target.categoryId ?? null,
  accountId: target.accountId ?? null,
  currencyId: UAH,
  amount,
});
const october: OverviewDays = [
  spent('01', '300.00', { categoryId: 'groceries' }),
  spent('03', '200.00', { categoryId: 'groceries' }),
  spent('03', '100.00', { categoryId: 'cafe' }),
  spent('05', '150.00', { categoryId: 'transport' }),
  spent('06', '400.00', { accountId: 'loan' }),
  spent('07', '50.00', { categoryId: 'gifts' }),
  spent('08', '30.00'),
  { ...spent('05', '9000.00', { categoryId: 'salary' }), type: 'income' },
];

// Where a row leads, read off the URL.
function Location() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

// The period on screen, between the two waiting either side of it, which show their own totals.
const shownPanel = (): HTMLElement => {
  const waiting = document.querySelector('[inert]');
  const panel = [...(waiting?.parentElement?.children ?? [])].find((child) => !child.hasAttribute('inert'));
  if (!(panel instanceof HTMLElement)) {
    throw new Error('No period on screen');
  }
  return panel;
};
// What the period on screen brought in or gave out.
const totalOf = (label: 'Income' | 'Expenses') =>
  within(shownPanel()).getByText(label, { selector: 'dt' }).parentElement?.textContent;

// A segment of the ring, by its row's key.
const segment = (ring: HTMLElement, key: string): Element => {
  const found = ring.querySelector(`path[data-key="${key}"]`);
  if (!found) {
    throw new Error(`No segment for ${key}`);
  }
  return found;
};

// Seeded rather than fetched: the page's arithmetic and what it offers is the point here.
const renderPage = (entry: string, stores = new RootStore()) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  queryClient.setQueryData(queryKeys.profile, { displayName: 'Me', startDayOfWeek: 1, mainCurrencyId: UAH, language: 'en', exchangeRates: null });
  queryClient.setQueryData(queryKeys.currencies, [{ id: UAH, code: 'UAH', name: 'Hryvnia', symbol: '₴' }]);
  queryClient.setQueryData(queryKeys.exchangeRates, { base: 'UAH', rates: {}, publishedOn: '2026-10-12', provider: 'test', attribution: null });
  queryClient.setQueryData(queryKeys.allCategories(groupId), categories);
  queryClient.setQueryData(queryKeys.allAccounts(groupId), [loan, card]);
  for (const month of ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12']) {
    queryClient.setQueryData(queryKeys.overviewDays(groupId, month), month === '2026-10' ? october : []);
  }
  // The year October is in, and the ones either side of it.
  for (const year of ['2025', '2026', '2027']) {
    queryClient.setQueryData(queryKeys.overviewDays(groupId, year), year === '2026' ? october : []);
  }
  const group = { id: groupId, name: 'Home', ownerId: 'u1', archivedAt: null, role: 'owner' as const };
  const scope = { group, ability: defineAbilityFor({ role: 'owner', archived: false }) };

  const wrapper = ({ children }: { children: ReactNode }) => (
    <StoresProvider stores={stores}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[entry]}>
          <GroupScopeContext.Provider value={scope}>
            <Routes>
              <Route path="/g/:groupId/overview" element={children} />
              <Route path="*" element={<Location />} />
            </Routes>
          </GroupScopeContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>
    </StoresProvider>
  );
  return render(<OverviewPage />, { wrapper });
};

describe('OverviewPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 12, 15));
  });
  afterEach(() => {
    vi.useRealTimers();
    // Where the page remembers which chart it shows.
    localStorage.clear();
  });

  it("shows the month's spending on average and in all", () => {
    renderPage(`/g/${groupId}/overview?month=2026-10`);

    // 1 230 over the twelve days so far.
    expect(screen.getByText('₴102.50')).toBeTruthy();
    expect(screen.getByText('₴717.50')).toBeTruthy();
    expect(screen.getByText('For the month').parentElement?.textContent).toContain('₴1,230.00');
  });

  it('shows what the month brought in and gave out, on either tab', () => {
    renderPage(`/g/${groupId}/overview?month=2026-10`);

    // The salary, and everything spent and paid off.
    expect(totalOf('Income')).toContain('₴9,000.00');
    expect(totalOf('Expenses')).toContain('₴1,230.00');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Income' }), { button: 0 });
    expect(totalOf('Income')).toContain('₴9,000.00');
    expect(totalOf('Expenses')).toContain('₴1,230.00');
  });

  it('shows them for a month gone by, and zero for one still to come', () => {
    vi.setSystemTime(new Date(2026, 11, 13, 12));
    const { unmount } = renderPage(`/g/${groupId}/overview?month=2026-10`);
    expect(totalOf('Income')).toContain('₴9,000.00');
    unmount();

    vi.setSystemTime(new Date(2026, 9, 12, 15));
    renderPage(`/g/${groupId}/overview?month=2026-11`);
    expect(totalOf('Income')).toContain('₴0.00');
    expect(totalOf('Expenses')).toContain('₴0.00');
  });

  it('lists the three largest with their share, and folds the rest into one row that opens', () => {
    renderPage(`/g/${groupId}/overview?month=2026-10`);

    expect(screen.getByText('Groceries')).toBeTruthy();
    // 500 of 1 230.
    expect(screen.getByText('40.7%')).toBeTruthy();
    expect(screen.getByText('Loan')).toBeTruthy();
    expect(screen.getByText('Debt')).toBeTruthy();
    expect(screen.getByText('Transport')).toBeTruthy();
    expect(screen.queryByText('Cafe')).toBeNull();

    const more = screen.getByRole('button', { name: /More/ });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(more.textContent).toContain('₴180.00');
    fireEvent.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Cafe')).toBeTruthy();
    expect(screen.getByText('Gifts')).toBeTruthy();
    expect(screen.getByText('No category')).toBeTruthy();
  });

  it('hides every amount with amounts hidden, the chart\'s scale too, and keeps the shares', () => {
    const stores = new RootStore();
    stores.privacy.setAmountsHidden(true, { persist: false });
    const { container } = renderPage(`/g/${groupId}/overview?month=2026-10`, stores);

    expect(totalOf('Expenses')).toContain('₴••••');
    expect(screen.getByText('Groceries')).toBeTruthy();
    expect(screen.getByText('40.7%')).toBeTruthy();
    // No amount anywhere on the page: digits around a decimal mark, that aren't a share.
    expect(container.textContent).not.toMatch(/\d\.\d{2}(?!\d*%)/);
    // The gridlines stay, but none says how much it stands for.
    const scale = [...container.querySelectorAll('svg text[text-anchor="end"]')].map((label) => label.textContent);
    expect(scale.length).toBeGreaterThan(1);
    expect(scale.every((label) => label === '' || label === '0')).toBe(true);
  });

  it('shows what was received on the income tab', () => {
    renderPage(`/g/${groupId}/overview?month=2026-10`);

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Income' }), { button: 0 });
    expect(screen.getByText('Salary')).toBeTruthy();
    expect(screen.queryByText('Groceries')).toBeNull();
  });

  it("leads from a category to the month's transactions in it", () => {
    renderPage(`/g/${groupId}/overview?month=2026-10`);

    fireEvent.click(screen.getByRole('button', { name: /Groceries/ }));
    expect(screen.getByTestId('location').textContent).toBe(`/g/${groupId}/transactions?month=2026-10&category=groceries`);
  });

  it("leads from a debt to the month's transfers into it and out of it", () => {
    renderPage(`/g/${groupId}/overview?month=2026-10`);

    fireEvent.click(screen.getByRole('button', { name: /Loan/ }));
    expect(screen.getByTestId('location').textContent).toBe(
      `/g/${groupId}/transactions?month=2026-10&account=loan&type=transfer`,
    );
  });

  it('leaves money with no category where it is', () => {
    renderPage(`/g/${groupId}/overview?month=2026-10`);

    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    expect(screen.queryByRole('button', { name: /No category/ })).toBeNull();
    expect(screen.getByText('No category')).toBeTruthy();
  });

  it('opens the month as one flow, and goes back to the overview', () => {
    renderPage(`/g/${groupId}/overview?month=2026-10`);

    fireEvent.click(screen.getByRole('button', { name: 'Flow' }));
    const dialog = screen.getByRole('dialog', { name: 'Money flow' });
    expect(dialog.textContent).toContain('October 2026');
    // 9 000 received, 1 230 spent.
    // The figure above the chart, besides the flow of that name on it.
    expect(within(dialog).getByText('Left over', { selector: 'dt' }).parentElement?.textContent).toContain('₴7,770.00');
    expect(screen.getByRole('img', { name: 'Where the money came from and where it went, October 2026' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Salary/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it("leads from a flow to the month's transactions behind it", () => {
    renderPage(`/g/${groupId}/overview?month=2026-10`);

    fireEvent.click(screen.getByRole('button', { name: 'Flow' }));
    fireEvent.click(screen.getByRole('button', { name: /Groceries/ }));
    expect(screen.getByRole('dialog').textContent).toContain('40.7% of expenses');
    fireEvent.click(screen.getByRole('button', { name: 'Transactions' }));
    expect(screen.getByTestId('location').textContent).toBe(`/g/${groupId}/transactions?month=2026-10&category=groceries`);
  });

  it('says so for a month with nothing in it', () => {
    renderPage(`/g/${groupId}/overview?month=2026-11`);

    expect(screen.getAllByText('Nothing spent in this period').length).toBeGreaterThan(0);
  });

  it('opens on the month another page was last on, and passes its own on', async () => {
    const stores = new RootStore();
    stores.month.setMonth('2026-11');
    renderPage(`/g/${groupId}/overview`, stores);
    expect(screen.getByText('November 2026')).toBeTruthy();

    // The strip eases over to the month before, then the page moves to it.
    fireEvent.click(screen.getByRole('button', { name: 'Previous period' }));
    await vi.waitFor(() => expect(stores.month.month).toBe('2026-10'));
    expect(screen.getByText('October 2026')).toBeTruthy();
  });

  it('shows a year a month to a column, with what it adds up to', () => {
    renderPage(`/g/${groupId}/overview?period=2026`);

    expect(screen.getByRole('button', { name: 'Period: 2026. Choose another' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Expenses by month, 2026' })).toBeTruthy();
    expect(screen.getByText('For the year').parentElement?.textContent).toContain('₴1,230.00');
    // 1 230 over the 285 days of the year so far.
    expect(screen.getByText('Per day').parentElement?.textContent).toContain('₴4.32');
    // What the year brought in, not only its month under way.
    expect(totalOf('Income')).toContain('₴9,000.00');
  });

  it('switches to another period from the menu behind its name, and shares it with the transactions', () => {
    const stores = new RootStore();
    renderPage(`/g/${groupId}/overview?month=2026-10`, stores);

    fireEvent.click(screen.getByRole('button', { name: 'Period: October 2026. Choose another' }));
    fireEvent.click(screen.getByRole('button', { name: /^Year/ }));

    expect(screen.getByRole('button', { name: 'Period: 2026. Choose another' })).toBeTruthy();
    // What the transactions tab leads to.
    expect(stores.month.period).toBe('2026');
  });

  it("leads from a category to the period's transactions in it", () => {
    renderPage(`/g/${groupId}/overview?period=2026`);

    fireEvent.click(screen.getByRole('button', { name: /Groceries/ }));
    expect(screen.getByTestId('location').textContent).toBe(`/g/${groupId}/transactions?period=2026&category=groceries`);
  });

  it('shows how the month divides between categories as a ring, with what it adds up to in the middle', () => {
    const { unmount } = renderPage(`/g/${groupId}/overview?month=2026-10`);
    expect(screen.getByRole('img', { name: 'Expenses by day, October 2026' })).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: 'Categories' }));
    expect(screen.queryByRole('img', { name: 'Expenses by day, October 2026' })).toBeNull();
    const ring = screen.getByRole('img', { name: 'Expenses by category, October 2026' });
    // Groceries, the loan, transport, the cafe, gifts, and what has no category.
    expect(ring.querySelectorAll('path[data-key]')).toHaveLength(6);
    expect(ring.parentElement?.textContent).toContain('For the month₴1,230.00');

    // And opens on it next time.
    unmount();
    renderPage(`/g/${groupId}/overview?month=2026-10`);
    expect(screen.getByRole('img', { name: 'Expenses by category, October 2026' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Categories' }).getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getByRole('radio', { name: 'Days' }));
    expect(screen.getByRole('img', { name: 'Expenses by day, October 2026' })).toBeTruthy();
  });

  it("reads out a tapped segment, and leads from it to the month's transactions in it", () => {
    renderPage(`/g/${groupId}/overview?month=2026-10`);
    fireEvent.click(screen.getByRole('radio', { name: 'Categories' }));
    const ring = screen.getByRole('img', { name: 'Expenses by category, October 2026' });

    fireEvent.click(segment(ring, 'category:groceries'));
    // 500 of 1 230.
    expect(ring.parentElement?.textContent).toContain('Groceries₴500.00 · 40.7%');
    fireEvent.click(screen.getByRole('button', { name: 'Transactions' }));
    expect(screen.getByTestId('location').textContent).toBe(`/g/${groupId}/transactions?month=2026-10&category=groceries`);
  });

  it('lets go of a segment on a second tap or a tap elsewhere, and leaves money with no category where it is', () => {
    renderPage(`/g/${groupId}/overview?month=2026-10`);
    fireEvent.click(screen.getByRole('radio', { name: 'Categories' }));
    const ring = screen.getByRole('img', { name: 'Expenses by category, October 2026' });
    const none = segment(ring, 'none');

    fireEvent.click(none);
    expect(ring.parentElement?.textContent).toContain('No category₴30.00');
    expect(screen.queryByRole('button', { name: 'Transactions' })).toBeNull();
    fireEvent.click(none);
    expect(ring.parentElement?.textContent).not.toContain('No category');

    fireEvent.click(segment(ring, 'debt:loan'));
    expect(ring.parentElement?.textContent).toContain('LoanDebt₴400.00');
    fireEvent.pointerDown(screen.getByText('Per day'));
    expect(ring.parentElement?.textContent).not.toContain('Loan');
  });
});
