import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { RequireSession } from '@/features/auth/require-session';
import { OnboardingPage } from '@/features/profile/onboarding-page';
import { RequireOnboarded } from '@/features/profile/require-onboarded';
import { api } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { rootStore } from '@/stores/root-store';
import { InvitePage } from './invite-page';

const GROUP_ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';

const preview = {
  groupId: GROUP_ID,
  groupName: 'Household',
  role: 'member' as const,
  inviterName: 'Anna',
  expiresAt: '2026-12-10T12:00:00.000Z',
};

const group = { id: GROUP_ID, name: 'Household', ownerId: GROUP_ID, archivedAt: null, role: 'member' as const };

// Where a link leads, shown with the state it carried, so a test can see where the person goes next.
function Landing({ name }: { name: string }) {
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  return <p>{`${name} ${location.pathname}${from ? ` from ${from}` : ''}`}</p>;
}

function renderApp(queryClient: QueryClient, initialEntry: string | { pathname: string; state: unknown } = `/invite/${TOKEN}`) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          {/* As in the app's router. */}
          <Route path="/invite/:token" element={<RequireSession signedOut={<InvitePage />} />}>
            <Route element={<RequireOnboarded />}>
              <Route index element={<InvitePage />} />
            </Route>
          </Route>
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route path="/register" element={<Landing name="register" />} />
          <Route path="/login" element={<Landing name="login" />} />
          <Route path="/g/:groupId" element={<Landing name="group" />} />
          <Route path="/" element={<Landing name="home" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function newQueryClient({ onboarded = true, groups = [] as (typeof group)[] } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  queryClient.setQueryData(queryKeys.onboardingStatus, { isOnboarded: onboarded, missingFields: onboarded ? [] : ['displayName'] });
  queryClient.setQueryData(queryKeys.profile, onboarded ? { displayName: 'Ben', startDayOfWeek: 1, mainCurrencyId: 1, language: 'en', exchangeRates: null } : null);
  queryClient.setQueryData(queryKeys.currencies, [{ id: 1, code: 'EUR', name: 'Euro' }]);
  queryClient.setQueryData(queryKeys.groups, groups);
  return queryClient;
}

describe('InvitePage', () => {
  const previewInvite = vi.spyOn(api.invites, 'preview');
  const acceptInvite = vi.spyOn(api.invites, 'accept');
  const listGroups = vi.spyOn(api.groups, 'list');

  beforeEach(() => {
    localStorage.clear();
    previewInvite.mockReset().mockResolvedValue({ status: 200, body: preview } as never);
    acceptInvite.mockReset();
    listGroups.mockReset().mockResolvedValue({ status: 200, body: [group] } as never);
    rootStore.session.clear();
  });

  describe('signed out', () => {
    it('says what the invitation is, from whom, and offers a way in', async () => {
      renderApp(newQueryClient());

      expect(await screen.findByText('Join “Household”')).toBeTruthy();
      expect(screen.getByText('Anna invites you to this group in Finance Pal.')).toBeTruthy();
      expect(screen.getByText('Your role: Member')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Join the group' })).toBeNull();
      expect(previewInvite.mock.calls[0][0]).toMatchObject({ params: { token: TOKEN } });
    });

    it('sends someone without an account to register, to come back here afterwards', async () => {
      renderApp(newQueryClient());

      fireEvent.click(await screen.findByRole('link', { name: 'Create an account' }));

      expect(await screen.findByText(`register /register from /invite/${TOKEN}`)).toBeTruthy();
    });

    it('sends someone with an account to log in, to come back here afterwards', async () => {
      renderApp(newQueryClient());

      fireEvent.click(await screen.findByRole('link', { name: 'I have an account' }));

      expect(await screen.findByText(`login /login from /invite/${TOKEN}`)).toBeTruthy();
    });

    it("doesn't name an inviter who has no name", async () => {
      previewInvite.mockResolvedValue({ status: 200, body: { ...preview, inviterName: null } } as never);
      renderApp(newQueryClient());

      expect(await screen.findByText('You are invited to this group in Finance Pal.')).toBeTruthy();
    });

    it("says so when the link doesn't work", async () => {
      previewInvite.mockResolvedValue({ status: 404, body: { message: 'Not found' } } as never);
      renderApp(newQueryClient());

      expect(await screen.findByText('This invitation doesn’t work')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Go to the app' }).getAttribute('href')).toBe('/login');
    });
  });

  describe('signed in', () => {
    beforeEach(() => {
      rootStore.session.set({ accessToken: 'access-1', refreshToken: 'refresh-1', user: { id: 'u2', email: 'ben@example.com' } });
    });

    it('joins the group and opens it', async () => {
      acceptInvite.mockResolvedValue({ status: 200, body: { groupId: GROUP_ID, joined: true } } as never);
      renderApp(newQueryClient());

      expect(await screen.findByText('Signed in as ben@example.com.', { exact: false })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Join the group' }));

      expect(await screen.findByText(`group /g/${GROUP_ID}`)).toBeTruthy();
      expect(acceptInvite.mock.calls[0][0]).toMatchObject({ params: { token: TOKEN } });
      // The groups list is fetched again, so the group is there to open.
      await waitFor(() => expect(listGroups).toHaveBeenCalled());
    });

    it('opens the group for someone already in it, without using the link', async () => {
      renderApp(newQueryClient({ groups: [group] }));

      expect(await screen.findByText('You are already in this group.')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Open the group' }).getAttribute('href')).toBe(`/g/${GROUP_ID}`);
      expect(screen.queryByRole('button', { name: 'Join the group' })).toBeNull();
      expect(acceptInvite).not.toHaveBeenCalled();
    });

    it('says so when the link stopped working before the person joined', async () => {
      acceptInvite.mockResolvedValue({ status: 404, body: { message: 'Not found' } } as never);
      renderApp(newQueryClient());

      fireEvent.click(await screen.findByRole('button', { name: 'Join the group' }));

      expect(await screen.findByText(/It may have expired, been used up or been revoked/)).toBeTruthy();
    });

    it('goes through onboarding first, and comes back to the invitation after it', async () => {
      const profile = { displayName: 'ben', startDayOfWeek: 1, mainCurrencyId: 1, language: 'en', exchangeRates: null };
      const updateProfile = vi.spyOn(api.onboarding, 'updateProfile').mockResolvedValue({ status: 200, body: profile } as never);
      vi.spyOn(api.onboarding, 'status').mockResolvedValue({ status: 200, body: { isOnboarded: true, missingFields: [] } } as never);
      renderApp(newQueryClient({ onboarded: false }));

      expect(await screen.findByText('Welcome')).toBeTruthy();
      expect(screen.queryByText('Join “Household”')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

      expect(await screen.findByRole('button', { name: 'Join the group' })).toBeTruthy();
      expect(updateProfile).toHaveBeenCalledTimes(1);
    });

    it('leaves onboarding that is done already for where the person was going', async () => {
      renderApp(newQueryClient(), { pathname: '/onboarding', state: { from: `/invite/${TOKEN}` } });

      expect(await screen.findByRole('button', { name: 'Join the group' })).toBeTruthy();
    });
  });
});
