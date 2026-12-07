import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineAbilityFor, type MemberRole } from '@ft/shared-contracts';
import '@/i18n';
import { GroupScopeContext } from '@/features/groups/group-context';
import { api } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { rootStore } from '@/stores/root-store';
import { AccountsPage } from './accounts-page';
import type { Account } from './queries';

const groupId = '11111111-1111-4111-8111-111111111111';

const account = (id: string, overrides: Partial<Account> = {}): Account => ({
  id,
  groupId,
  type: 'regular',
  name: id,
  currencyId: 1,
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
  balance: '10.00',
  plannedBalance: '10.00',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

// One of each: an account in use, savings, and one already put away — still flagged the group's
// favourite, as archiving leaves the flag alone.
const wallet = account('wallet', { name: 'Wallet' });
const piggy = account('piggy', { name: 'Piggy bank', type: 'savings', sortOrder: 1 });
const oldCard = account('old-card', {
  name: 'Old card',
  isFavourite: true,
  archived: true,
  archivedAt: '2026-02-01T00:00:00.000Z',
});

// Seeded rather than fetched: this is about what the page offers for an account, not about loading
// it. The accounts page asks for archived accounts too, so both lists are seeded — the one it reads
// and the live one the dialogs it renders read.
const wrapper = (role: MemberRole = 'owner', all: Account[] = [wallet, piggy, oldCard]) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  queryClient.setQueryData(queryKeys.allAccounts(groupId), all);
  queryClient.setQueryData(queryKeys.accounts(groupId), all.filter((candidate) => !candidate.archived));
  queryClient.setQueryData(queryKeys.categories(groupId), []);
  queryClient.setQueryData(queryKeys.currencies, [{ id: 1, code: 'USD', name: 'US dollar' }]);
  queryClient.setQueryData(queryKeys.profile, { id: 'u1', email: 'u1@example.com', mainCurrencyId: 1 });
  const group = { id: groupId, name: 'Home', ownerId: 'u1', archivedAt: null, role };
  const scope = { group, ability: defineAbilityFor({ role, archived: false }) };

  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/g/${groupId}/accounts`]}>
        <GroupScopeContext.Provider value={scope}>{children}</GroupScopeContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>
  );
};

// A row is opened by its name: the one for an archived account sits inside a fold, where a query by
// role would not look.
const openAccount = (name: string) => fireEvent.click(screen.getByText(name));
const confirm = (label: string) => fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: label }));

describe('AccountsPage archiving', () => {
  const archive = vi.spyOn(api.accounts, 'archive');
  const restore = vi.spyOn(api.accounts, 'restore');
  // Either one refetches the accounts, which would otherwise go looking for a server.
  const list = vi.spyOn(api.accounts, 'list');

  beforeEach(() => {
    archive.mockReset();
    archive.mockResolvedValue({ status: 200, body: { ...wallet, archived: true } } as never);
    restore.mockReset();
    restore.mockResolvedValue({ status: 200, body: { ...oldCard, archived: false } } as never);
    list.mockReset();
    list.mockResolvedValue({ status: 200, body: [wallet, piggy, oldCard] } as never);
  });

  it('archives an account once the confirmation is accepted', async () => {
    render(<AccountsPage />, { wrapper: wrapper() });

    openAccount('Wallet');
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(screen.getByRole('alertdialog').textContent).toContain('Archive “Wallet”?');
    expect(archive).not.toHaveBeenCalled();

    confirm('Archive');
    await waitFor(() => expect(archive).toHaveBeenCalledTimes(1));
    expect(archive.mock.calls[0][0]).toMatchObject({ params: { groupId, accountId: 'wallet' }, body: {} });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('offers an archived account its way back, and nothing to record on it', async () => {
    render(<AccountsPage />, { wrapper: wrapper() });

    openAccount('Old card');
    expect(screen.queryByRole('button', { name: 'Expense' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(screen.getByRole('alertdialog').textContent).toContain('Restore “Old card”?');

    confirm('Restore');
    await waitFor(() => expect(restore).toHaveBeenCalledTimes(1));
    expect(restore.mock.calls[0][0]).toMatchObject({ params: { groupId, accountId: 'old-card' }, body: {} });
  });

  it('takes the star off an archived favourite, in the list and in its sheet', () => {
    render(<AccountsPage />, { wrapper: wrapper() });

    // No row wears the star: a new transaction never starts on an archived account.
    expect(screen.queryByLabelText('Favourite')).toBeNull();

    openAccount('Old card');
    const star = screen.getByRole('button', { name: 'Make favourite' });
    expect(star.getAttribute('aria-pressed')).toBe('false');
    expect(star.hasAttribute('disabled')).toBe(true);
  });

  it('hides the balances with amounts hidden, in the list and in an account\'s sheet', () => {
    rootStore.privacy.setAmountsHidden(true, { persist: false });
    try {
      render(<AccountsPage />, { wrapper: wrapper() });

      expect(screen.getByText('Wallet')).toBeTruthy();
      expect(document.body.textContent).toContain('$••••');
      expect(document.body.textContent).not.toMatch(/\d\.\d{2}/);

      openAccount('Wallet');
      expect(screen.getByRole('dialog').textContent).toContain('$••••');
      expect(document.body.textContent).not.toMatch(/\d\.\d{2}/);
    } finally {
      rootStore.privacy.setAmountsHidden(false, { persist: false });
    }
  });

  it('offers neither to a viewer, who may not change accounts', () => {
    render(<AccountsPage />, { wrapper: wrapper('viewer') });

    openAccount('Wallet');
    // The sheet is open all the same: a viewer is offered what there is to read.
    expect(screen.getByRole('button', { name: 'Transactions' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
  });
});

// Two everyday accounts, one put aside, two debts of yours and one owed to you, and one put away:
// enough for sections with rows to swap, sections of one, and a tab apart.
const cash = account('cash', { name: 'Cash' });
const card = account('card', { name: 'Card' });
const jar = account('jar', { name: 'Jar', type: 'savings' });
const loan = account('loan', { name: 'Loan', type: 'debt', balance: '-50.00' });
const mortgage = account('mortgage', { name: 'Mortgage', type: 'debt', balance: '-1000.00' });
const sam = account('sam', { name: 'Sam', type: 'debt', balance: '20.00' });
const ordered = [cash, card, jar, loan, mortgage, sam, oldCard];

const rowNames = () => screen.getAllByRole('button', { name: /^Move/ }).map((grip) => grip.getAttribute('aria-label'));
const startReordering = () => fireEvent.click(screen.getByRole('button', { name: 'Reorder' }));
// The page's action is drawn twice, once for each layout: a button from md up, a floating one on
// a phone. Only one of the two is ever on screen; without stylesheets, both are here.
const saveOrder = () => fireEvent.click(screen.getAllByRole('button', { name: 'Save order' })[0]);
const moveDown = (name: string) => fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'ArrowDown' });
const showTab = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));

describe('AccountsPage reordering', () => {
  const reorder = vi.spyOn(api.accounts, 'reorder');
  // A saved reorder refetches the list, which would otherwise go looking for a server.
  const list = vi.spyOn(api.accounts, 'list');

  beforeEach(() => {
    reorder.mockReset();
    reorder.mockResolvedValue({ status: 200, body: [] } as never);
    list.mockReset();
    list.mockResolvedValue({ status: 200, body: ordered } as never);
  });

  it('only offers to rearrange the tab once asked, and puts the rows back afterwards', () => {
    render(<AccountsPage />, { wrapper: wrapper('owner', ordered) });
    expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull();

    startReordering();
    // This tab's accounts, section by section; the debts are on a tab of their own.
    expect(rowNames()).toEqual(['Move “Cash”', 'Move “Card”', 'Move “Jar”']);
    expect(screen.queryByRole('button', { name: 'Reorder' })).toBeNull();
    // The archived fold is not part of it.
    expect(screen.queryByText('Archived')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Reorder' })).toBeTruthy();
  });

  it('saves every account in the order it ended up in, the other tab’s and archived ones after', async () => {
    render(<AccountsPage />, { wrapper: wrapper('owner', ordered) });

    startReordering();
    moveDown('Move “Cash”');
    expect(rowNames()).toEqual(['Move “Card”', 'Move “Cash”', 'Move “Jar”']);

    saveOrder();

    await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
    expect(reorder.mock.calls[0][0]).toMatchObject({
      params: { groupId },
      body: { accountIds: ['card', 'cash', 'jar', 'loan', 'mortgage', 'sam', 'old-card'] },
    });
    // Saved: the list goes back to being read.
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull());
  });

  it('moves an account only within its section', () => {
    render(<AccountsPage />, { wrapper: wrapper('owner', ordered) });

    startReordering();
    // Card is the last of the everyday accounts: the savings below are another section.
    moveDown('Move “Card”');
    expect(rowNames()).toEqual(['Move “Cash”', 'Move “Card”', 'Move “Jar”']);
  });

  it('rearranges the debts on their own tab', async () => {
    render(<AccountsPage />, { wrapper: wrapper('owner', ordered) });

    showTab('Debts');
    startReordering();
    expect(rowNames()).toEqual(['Move “Loan”', 'Move “Mortgage”', 'Move “Sam”']);
    moveDown('Move “Loan”');

    saveOrder();
    await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
    expect(reorder.mock.calls[0][0]).toMatchObject({
      body: { accountIds: ['cash', 'card', 'jar', 'mortgage', 'loan', 'sam', 'old-card'] },
    });
  });

  it('keeps the order to try again when saving it fails', async () => {
    reorder.mockRejectedValue(new Error('offline'));
    render(<AccountsPage />, { wrapper: wrapper('owner', ordered) });

    startReordering();
    moveDown('Move “Cash”');
    saveOrder();

    expect(await screen.findByText('Something went wrong. Please try again.')).toBeTruthy();
    expect(rowNames()).toEqual(['Move “Card”', 'Move “Cash”', 'Move “Jar”']);
  });

  it('offers nothing to rearrange on the total, with no section of more than one, or to a viewer', () => {
    const { unmount } = render(<AccountsPage />, { wrapper: wrapper('owner', ordered) });
    showTab('Total');
    expect(screen.queryByRole('button', { name: 'Reorder' })).toBeNull();
    unmount();

    const single = render(<AccountsPage />, { wrapper: wrapper('owner', [wallet, oldCard]) });
    expect(screen.queryByRole('button', { name: 'Reorder' })).toBeNull();
    single.unmount();

    // Two accounts, but each the only one in its section: neither has anywhere to go.
    const apart = render(<AccountsPage />, { wrapper: wrapper('owner', [cash, jar]) });
    expect(screen.queryByRole('button', { name: 'Reorder' })).toBeNull();
    apart.unmount();

    render(<AccountsPage />, { wrapper: wrapper('viewer', ordered) });
    expect(screen.queryByRole('button', { name: 'Reorder' })).toBeNull();
  });
});

describe('AccountsPage transfers', () => {
  it('takes money out of savings into the account picked next', () => {
    render(<AccountsPage />, { wrapper: wrapper() });

    openAccount('Piggy bank');
    fireEvent.click(screen.getByRole('button', { name: 'Transfer' }));

    // Where it goes is asked first; the savings account is where it comes from.
    const picker = screen.getByRole('dialog', { name: 'Add transaction' });
    fireEvent.click(within(picker).getByRole('button', { name: /Wallet/ }));

    const form = screen.getByRole('dialog', { name: 'Add transfer' });
    expect(within(form).getByRole('button', { name: /From account.*Piggy bank/ })).toBeTruthy();
    expect(within(form).getByRole('button', { name: /To account.*Wallet/ })).toBeTruthy();
  });
});
