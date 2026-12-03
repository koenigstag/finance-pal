import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { api } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { PushAmountsCard } from './push-amounts-card';

const profile = { displayName: 'Me', startDayOfWeek: 1, mainCurrencyId: 1, language: 'en', exchangeRates: null, hidePushAmounts: false };

function wrapper(seeded = profile) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  queryClient.setQueryData(queryKeys.profile, seeded);
  queryClient.setQueryData(queryKeys.onboardingStatus, { isOnboarded: true, missingFields: [] });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

describe('PushAmountsCard', () => {
  const updateProfile = vi.spyOn(api.onboarding, 'updateProfile');
  // Saving refetches whether onboarding is done, which would otherwise go looking for a server.
  const status = vi.spyOn(api.onboarding, 'status');

  beforeEach(() => {
    updateProfile.mockReset();
    status.mockReset().mockResolvedValue({ status: 200, body: { isOnboarded: true, missingFields: [] } } as never);
  });

  it('saves hiding amounts on the profile, for every device', async () => {
    updateProfile.mockResolvedValue({ status: 200, body: { ...profile, hidePushAmounts: true } } as never);
    render(<PushAmountsCard />, { wrapper: wrapper() });
    const box = screen.getByRole('checkbox', { name: 'Hide amounts' });

    expect(screen.getByText('On every device')).toBeTruthy();
    expect(box.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(box);

    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    expect(updateProfile.mock.calls[0][0]).toMatchObject({ body: { hidePushAmounts: true } });
    // Nothing else of the profile's is sent along with it.
    expect(Object.keys((updateProfile.mock.calls[0][0] as { body: object }).body)).toEqual(['hidePushAmounts']);
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Hide amounts' }).getAttribute('aria-checked')).toBe('true'));
  });

  it('shows what the profile has, and turns it off again', async () => {
    updateProfile.mockResolvedValue({ status: 200, body: profile } as never);
    render(<PushAmountsCard />, { wrapper: wrapper({ ...profile, hidePushAmounts: true }) });
    const box = screen.getByRole('checkbox', { name: 'Hide amounts' });

    expect(box.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(box);

    await waitFor(() => expect(updateProfile.mock.calls[0]?.[0]).toMatchObject({ body: { hidePushAmounts: false } }));
  });

  it('says so when saving fails, and keeps what was there', async () => {
    updateProfile.mockResolvedValue({ status: 500, body: { message: 'Down' } } as never);
    render(<PushAmountsCard />, { wrapper: wrapper() });

    fireEvent.click(screen.getByRole('checkbox', { name: 'Hide amounts' }));

    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Hide amounts' }).getAttribute('aria-checked')).toBe('false');
  });
});
