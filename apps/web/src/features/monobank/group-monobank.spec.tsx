import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import type { Account } from '@/features/accounts/queries';
import type { Group } from '@/features/groups/queries';
import { api } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { RootStore } from '@/stores/root-store';
import { StoresProvider } from '@/stores/stores-context';
import { GroupMonobank } from './group-monobank';
import type { MonobankConnection, MonobankOverview } from './queries';

// Radix Select scrolls the chosen option into view, which jsdom can't.
Element.prototype.scrollIntoView = vi.fn();

const groupId = '11111111-1111-4111-8111-111111111111';
const me = '22222222-2222-4222-8222-222222222222';
const someoneElse = '33333333-3333-4333-8333-333333333333';
const UAH = 5;
const USD = 1;
const TOKEN = 'uFp0Dnwx9JqUOpg0dROJEDhOlrE4D5jLWIwRrS3TPoMg';

const group = (role: Group['role']): Group =>
  ({ id: groupId, name: 'Family', ownerId: me, role, archivedAt: null }) as Group;

const account = (id: string, name: string, currencyId: number): Account =>
  ({
    id,
    groupId,
    type: 'regular',
    name,
    currencyId,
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
  }) as Account;

const mono = account('44444444-4444-4444-8444-444444444444', 'Monobank', UAH);

const connection = (overrides: Partial<MonobankConnection> = {}): MonobankConnection => ({
  id: '55555555-5555-4555-8555-555555555555',
  groupId,
  userId: me,
  clientName: 'Анна Коваль',
  status: 'active',
  lastError: null,
  syncRequestedAt: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  accounts: [
    {
      id: '66666666-6666-4666-8666-666666666666',
      kind: 'card',
      name: 'Black ·1234',
      currency: 'UAH',
      balance: '5000.00',
      accountId: mono.id,
      createdAccount: false,
      closed: false,
      syncedFrom: '2026-12-01T10:00:00.000Z',
      syncedUntil: '2026-12-03T09:30:00.000Z',
      historyFrom: '2026-12-01T10:00:00.000Z',
    },
    {
      id: '77777777-7777-4777-8777-777777777777',
      kind: 'jar',
      name: 'Відпустка',
      currency: 'UAH',
      balance: '2000.00',
      accountId: null,
      createdAccount: false,
      closed: false,
      syncedFrom: null,
      syncedUntil: null,
      historyFrom: null,
    },
  ],
  ...overrides,
});

function renderWith(overview: MonobankOverview, role: Group['role'] = 'owner', stores = new RootStore()) {
  stores.session.set({ user: { id: me, email: 'me@example.test' }, accessToken: 'a', refreshToken: 'r' });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } } });
  queryClient.setQueryData(queryKeys.monobank(groupId), overview);
  queryClient.setQueryData(queryKeys.accounts(groupId), [mono, account('88888888-8888-4888-8888-888888888888', 'Dollars', USD)]);
  queryClient.setQueryData(queryKeys.currencies, [
    { id: USD, code: 'USD', name: 'US dollar' },
    { id: UAH, code: 'UAH', name: 'Hryvnia' },
  ]);
  queryClient.setQueryData(queryKeys.members(groupId), [
    { userId: me, email: 'me@example.test', role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' },
    { userId: someoneElse, email: 'anna@example.test', role: 'member', joinedAt: '2026-01-01T00:00:00.000Z' },
  ]);
  return render(
    <StoresProvider stores={stores}>
      <QueryClientProvider client={queryClient}>
        <GroupMonobank group={group(role)} open />
      </QueryClientProvider>
    </StoresProvider>,
  );
}

describe('GroupMonobank', () => {
  const connect = vi.spyOn(api.monobank, 'connect');
  const sync = vi.spyOn(api.monobank, 'sync');
  const replaceToken = vi.spyOn(api.monobank, 'replaceToken');
  const link = vi.spyOn(api.monobank, 'link');
  const list = vi.spyOn(api.monobank, 'list');
  const accounts = vi.spyOn(api.accounts, 'list');

  beforeEach(() => {
    localStorage.clear();
    for (const spy of [connect, sync, replaceToken, link]) {
      spy.mockReset();
    }
    // What a mutation refetches afterwards.
    list.mockReset().mockResolvedValue({ status: 200, body: { available: true, connections: [] } } as never);
    accounts.mockReset().mockResolvedValue({ status: 200, body: [mono] } as never);
  });
  afterEach(() => localStorage.clear());

  it("says the server can't connect banks until it's set up", () => {
    renderWith({ available: false, connections: [] });
    expect(screen.getByText("This server can't connect banks yet")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
  });

  it('connects with a token, and forgets it from the form', async () => {
    connect.mockResolvedValue({ status: 201, body: connection() } as never);
    renderWith({ available: true, connections: [] });
    const input = screen.getByLabelText('Personal token') as HTMLInputElement;

    expect(input.type).toBe('password');
    fireEvent.change(input, { target: { value: `  ${TOKEN} ` } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    await waitFor(() => expect(connect).toHaveBeenCalledTimes(1));
    expect(connect.mock.calls[0][0]).toMatchObject({ params: { groupId }, body: { token: TOKEN } });
    await waitFor(() => expect(input.value).toBe(''));
  });

  it('says so in plain words when monobank refuses the token', async () => {
    connect.mockResolvedValue({ status: 400, body: { statusCode: 400, message: "Monobank doesn't accept this token" } } as never);
    renderWith({ available: true, connections: [] });
    fireEvent.change(screen.getByLabelText('Personal token'), { target: { value: TOKEN } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    expect(await screen.findByText('Monobank doesn’t accept this token. Check that it was copied whole.')).toBeTruthy();
  });

  it('shows each card and jar, its balance, and how far it has been synced', () => {
    renderWith({ available: true, connections: [connection()] });

    expect(screen.getByText('Анна Коваль')).toBeTruthy();
    expect(screen.getByText('Connected by you')).toBeTruthy();
    expect(screen.getByText('Syncing')).toBeTruthy();
    expect(screen.getByText('Black ·1234')).toBeTruthy();
    expect(screen.getByText(/^\D*5,000\.00\D*$/)).toBeTruthy();
    expect(screen.getByText(/^Card · Synced /)).toBeTruthy();
    expect(screen.getByText('Jar')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Where Black ·1234 is synced' }).textContent).toBe('Monobank');
    expect(screen.getByRole('combobox', { name: 'Where Відпустка is synced' }).textContent).toBe('Don’t sync');
  });

  it('offers accounts in the same currency, and saves only what was changed', async () => {
    link.mockResolvedValue({ status: 200, body: connection() } as never);
    renderWith({ available: true, connections: [connection()] });

    fireEvent.click(screen.getByRole('combobox', { name: 'Where Відпустка is synced' }));
    const offered = screen.getAllByRole('option').map((option) => option.textContent);
    // The hryvnia card already syncs into "Monobank", and "Dollars" is in another currency.
    expect(offered).toEqual(['Don’t sync', 'New savings account']);
    fireEvent.click(screen.getByRole('option', { name: 'New savings account' }));

    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(link).toHaveBeenCalledTimes(1));
    expect(link.mock.calls[0][0]).toMatchObject({
      params: { groupId, connectionId: connection().id },
      body: { accounts: [{ id: '77777777-7777-4777-8777-777777777777', link: { kind: 'new' } }] },
    });
  });

  it('lets a member who did not connect it only look', () => {
    renderWith({ available: true, connections: [connection({ userId: someoneElse })] }, 'member');

    expect(screen.getByText('Connected by anna@example.test')).toBeTruthy();
    expect(screen.getByText('Into “Monobank”')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull();
    // They may still connect their own.
    expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy();
  });

  it('keeps a viewer from connecting one', () => {
    renderWith({ available: true, connections: [] }, 'viewer');
    expect(screen.queryByLabelText('Personal token')).toBeNull();
    expect(screen.getByText(/You are a viewer here/)).toBeTruthy();
  });

  it('asks for a sync now', async () => {
    const asked = connection({ syncRequestedAt: '2026-12-03T10:00:00.000Z' });
    sync.mockResolvedValue({ status: 202, body: asked } as never);
    list.mockResolvedValue({ status: 200, body: { available: true, connections: [asked] } } as never);
    renderWith({ available: true, connections: [connection()] });
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));

    await waitFor(() => expect(sync).toHaveBeenCalledTimes(1));
    expect(sync.mock.calls[0][0]).toMatchObject({ params: { groupId, connectionId: connection().id } });
    expect(await screen.findByText(/will be read again within a few minutes/)).toBeTruthy();
  });

  it('takes a new token when monobank stopped accepting the old one', async () => {
    replaceToken.mockResolvedValue({ status: 200, body: connection() } as never);
    renderWith({ available: true, connections: [connection({ status: 'token_invalid', lastError: 'Unknown token' })] });

    expect(screen.getByText('Needs a new token')).toBeTruthy();
    expect(screen.getByText(/no longer accepts the token/)).toBeTruthy();
    const input = screen.getAllByLabelText('Personal token')[0];
    fireEvent.change(input, { target: { value: TOKEN } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace the token' }));

    await waitFor(() => expect(replaceToken).toHaveBeenCalledTimes(1));
    expect(replaceToken.mock.calls[0][0]).toMatchObject({ params: { connectionId: connection().id }, body: { token: TOKEN } });
  });

  it('hides the balances in privacy mode', () => {
    const stores = new RootStore();
    stores.privacy.setAmountsHidden(true, { persist: false });
    const { container } = renderWith({ available: true, connections: [connection()] }, 'owner', stores);
    expect(container.textContent).not.toContain('5,000.00');
    expect(container.textContent).not.toContain('2,000.00');
    expect(container.textContent).toContain('••••');
  });
});
