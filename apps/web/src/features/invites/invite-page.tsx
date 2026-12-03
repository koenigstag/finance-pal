import { observer } from 'mobx-react-lite';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { FullPageSpinner } from '@/components/full-page-spinner';
import { QueryError } from '@/components/query-error';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { logout } from '@/features/auth/logout';
import { useGroups } from '@/features/groups/queries';
import { ApiError } from '@/lib/api/client';
import { useStores } from '@/stores/stores-context';
import { useAcceptInvite, useInvitePreview } from './queries';

/**
 * Where an invite link opens: which group, from whom and with what role, and a way in.
 *
 * Signed out, it offers to sign in or create an account, and either brings the person back here.
 * Signed in, after onboarding like any other page, it offers to join. Someone already in the group
 * is sent into it instead, their role as it was.
 */
export const InvitePage = observer(function InvitePage() {
  const { t, i18n } = useTranslation();
  const { token = '' } = useParams();
  const { session } = useStores();
  const preview = useInvitePreview(token);

  if (preview.isPending) {
    return <FullPageSpinner />;
  }
  if (preview.isError) {
    // A link that doesn't work answers 404, and one mangled in copying 400: either way, it's dead.
    if (preview.error instanceof ApiError && (preview.error.status === 404 || preview.error.status === 400)) {
      return <InvalidInvite signedIn={session.isSignedIn} />;
    }
    return <QueryError onRetry={() => void preview.refetch()} />;
  }

  const invite = preview.data;
  const role = t(`groups.roles.${invite.role}`);
  const expires = new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(invite.expiresAt));

  return (
    <InviteCard
      title={t('invite.title', { group: invite.groupName })}
      description={invite.inviterName ? t('invite.from', { name: invite.inviterName }) : t('invite.anonymous')}
    >
      <div className="flex flex-col gap-1 text-sm">
        <p className="font-medium">{t('invite.role', { role })}</p>
        <p className="text-muted-foreground">{t(`invite.roleHint.${invite.role}`)}</p>
        <p className="text-muted-foreground">{t('invite.expires', { date: expires })}</p>
      </div>
      {session.isSignedIn ? (
        <JoinActions token={token} groupId={invite.groupId} email={session.session?.user.email ?? ''} />
      ) : (
        <SignInActions />
      )}
    </InviteCard>
  );
});

function SignInActions() {
  const { t } = useTranslation();
  const location = useLocation();
  // Login and registration send the person back here once they're in.
  const state = { from: location.pathname + location.search };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">{t('invite.signInFirst')}</p>
      <Button asChild>
        <Link to="/register" state={state}>
          {t('invite.register')}
        </Link>
      </Button>
      <Button variant="outline" asChild>
        <Link to="/login" state={state}>
          {t('invite.login')}
        </Link>
      </Button>
    </div>
  );
}

function JoinActions({ token, groupId, email }: { token: string; groupId: string; email: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const groups = useGroups();
  const accept = useAcceptInvite(token);

  if (groups.isPending) {
    return <Spinner className="mx-auto size-6 text-muted-foreground" />;
  }
  if (groups.data?.some((group) => group.id === groupId)) {
    return (
      <div className="flex flex-col gap-2">
        <Alert>
          <AlertDescription>{t('invite.alreadyMember')}</AlertDescription>
        </Alert>
        <Button asChild>
          <Link to={`/g/${groupId}`} replace>
            {t('invite.open')}
          </Link>
        </Button>
      </div>
    );
  }

  const error = accept.error;
  return (
    <div className="flex flex-col gap-2">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>
            {error instanceof ApiError && error.status === 404 ? t('invite.invalid.description') : t('errors.generic')}
          </AlertDescription>
        </Alert>
      )}
      <Button
        disabled={accept.isPending}
        onClick={() =>
          accept.mutate(undefined, {
            onSuccess: (joined) => void navigate(`/g/${joined.groupId}`, { replace: true }),
          })
        }
      >
        {accept.isPending && <Spinner />}
        {t('invite.join')}
      </Button>
      <Button variant="ghost" asChild>
        <Link to="/" replace>
          {t('invite.notNow')}
        </Link>
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        {t('invite.signedInAs', { email })}{' '}
        {/* Signing out leaves the person on this page, now offering to sign in. */}
        <button type="button" className="underline" onClick={() => void logout()}>
          {t('invite.switchAccount')}
        </button>
      </p>
    </div>
  );
}

function InvalidInvite({ signedIn }: { signedIn: boolean }) {
  const { t } = useTranslation();

  return (
    <InviteCard title={t('invite.invalid.title')} description={t('invite.invalid.description')}>
      <Button asChild>
        <Link to={signedIn ? '/' : '/login'} replace>
          {t('invite.invalid.home')}
        </Link>
      </Button>
    </InviteCard>
  );
}

function InviteCard({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <main className="flex min-h-svh items-start justify-center p-4 pt-[calc(1rem+env(safe-area-inset-top))] sm:items-center">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {children}
        </CardContent>
      </Card>
    </main>
  );
}
