import { createBrowserRouter, Navigate } from 'react-router';
import { AccountsPage } from '@/features/accounts/accounts-page';
import { AuthPage } from '@/features/auth/auth-page';
import { BudgetPage } from '@/features/budget/budget-page';
import { CategoriesPage } from '@/features/categories/categories-page';
import { RequireSession } from '@/features/auth/require-session';
import { CreateGroupPage } from '@/features/groups/create-group-page';
import { GroupIndexRedirect } from '@/features/groups/group-index-redirect';
import { GroupLayout } from '@/features/groups/group-layout';
import { InvitePage } from '@/features/invites/invite-page';
import { OauthConsentPage } from '@/features/oauth/oauth-consent-page';
import { NotificationsPage } from '@/features/push/notifications-page';
import { OnboardingPage } from '@/features/profile/onboarding-page';
import { OverviewPage } from '@/features/overview/overview-page';
import { RequireOnboarded } from '@/features/profile/require-onboarded';
import { SettingsPage } from '@/features/profile/settings-page';
import { TransactionsPage } from '@/features/transactions/transactions-page';

export const router = createBrowserRouter(
  [
    { path: '/login', element: <AuthPage mode="login" /> },
    { path: '/register', element: <AuthPage mode="register" /> },
    // An invite link. Signed out, it says what the invitation is and offers to sign in; signed in,
    // and onboarded like anywhere else in the app, it offers to join.
    {
      path: '/invite/:token',
      element: <RequireSession signedOut={<InvitePage />} />,
      children: [{ element: <RequireOnboarded />, children: [{ index: true, element: <InvitePage /> }] }],
    },
    {
      element: <RequireSession />,
      children: [
        { path: '/onboarding', element: <OnboardingPage /> },
        {
          element: <RequireOnboarded />,
          children: [
            { path: '/', element: <GroupIndexRedirect /> },
            { path: '/groups/new', element: <CreateGroupPage /> },
            { path: '/settings', element: <SettingsPage /> },
            { path: '/settings/notifications', element: <NotificationsPage /> },
            // Where the API sends an app's sign-in (an AI assistant's, say) to be allowed.
            { path: '/oauth/consent', element: <OauthConsentPage /> },
            // The active group lives in the URL, so a reload or a shared link keeps it.
            {
              path: '/g/:groupId',
              element: <GroupLayout />,
              children: [
                // Accounts is the group's start page.
                { index: true, element: <Navigate to="accounts" replace /> },
                { path: 'accounts', element: <AccountsPage /> },
                { path: 'categories', element: <CategoriesPage /> },
                { path: 'transactions', element: <TransactionsPage /> },
                { path: 'budget', element: <BudgetPage /> },
                { path: 'overview', element: <OverviewPage /> },
              ],
            },
          ],
        },
      ],
    },
  ],
  // BASE_URL is Vite's `base`: "/" normally, the repository path (e.g. "/finance-pal/") on a
  // GitHub Pages project site. Routes and links stay written from the app's root either way.
  { basename: import.meta.env.BASE_URL },
);
