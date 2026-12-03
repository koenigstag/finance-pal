import { observer } from 'mobx-react-lite';
import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useStores } from '@/stores/stores-context';

/**
 * Guards every route below it. Reacts to the session disappearing at any time — logout in
 * another tab, or a refresh token rejected mid-use — not just on first render.
 *
 * Signed out, it sends the person to log in and back afterwards, unless the route has something
 * of its own to show them (`signedOut`), as an invite link does.
 */
export const RequireSession = observer(function RequireSession({ signedOut }: { signedOut?: ReactNode }) {
  const { session } = useStores();
  const location = useLocation();

  if (!session.isSignedIn) {
    return signedOut ?? <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return <Outlet />;
});
