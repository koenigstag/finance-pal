import { CheckIcon, CopyIcon, Link2Icon, Link2OffIcon, Share2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { INVITE_LIFETIME_DAYS, type AssignableMemberRole } from '@ft/shared-contracts';
import { QueryError } from '@/components/query-error';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import type { Group } from '@/features/groups/queries';
import { inviteUrl } from './invite-url';
import { useCreateInvite, useInvites, useRevokeInvite, type Invite } from './queries';

const ROLES: AssignableMemberRole[] = ['admin', 'member', 'viewer'];
const DEFAULT_LIFETIME = 7;

/**
 * Invite links, for owners and admins: make one with a role, how long it works and whether it's
 * for one person; see the ones that still work; take one back. A new link is shown once, right
 * after it's made: the API keeps only its hash.
 */
export function GroupInvites({ group, open }: { group: Group; open: boolean }) {
  const { t, i18n } = useTranslation();
  const invites = useInvites(group.id, open);
  const [created, setCreated] = useState<string>();
  const [revoking, setRevoking] = useState<Invite>();
  const until = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(
      new Date(iso),
    );

  return (
    <section className="flex flex-col gap-3" aria-labelledby="invite-links-title">
      <div className="flex flex-col gap-1">
        <h3 id="invite-links-title" className="text-sm font-medium">
          {t('groups.invites.title')}
        </h3>
        <p className="text-xs text-muted-foreground">{t('groups.invites.description')}</p>
      </div>

      {created ? (
        <NewInviteLink group={group} url={created} onDone={() => setCreated(undefined)} />
      ) : (
        <CreateInviteForm group={group} onCreated={(token) => setCreated(inviteUrl(token, window.location.origin, import.meta.env.BASE_URL))} />
      )}

      {invites.isError ? (
        <QueryError onRetry={() => void invites.refetch()} />
      ) : (
        invites.data &&
        invites.data.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">{t('groups.invites.active')}</span>
            <ul className="divide-y rounded-xl border">
              {invites.data.map((invite) => (
                <li key={invite.id} className="flex items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">
                      {t(`groups.roles.${invite.role}`)} · {t('groups.invites.until', { date: until(invite.expiresAt) })}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {invite.maxUses === 1
                        ? t('groups.invites.forOne')
                        : t('groups.invites.joined', { count: invite.uses })}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('groups.invites.revoke', {
                      role: t(`groups.roles.${invite.role}`),
                      date: until(invite.expiresAt),
                    })}
                    onClick={() => setRevoking(invite)}
                  >
                    <Link2OffIcon />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )
      )}

      <RevokeInviteDialog groupId={group.id} invite={revoking} onClose={() => setRevoking(undefined)} />
    </section>
  );
}

function CreateInviteForm({ group, onCreated }: { group: Group; onCreated: (token: string) => void }) {
  const { t } = useTranslation();
  const create = useCreateInvite(group.id);
  const [role, setRole] = useState<AssignableMemberRole>('member');
  const [lifetime, setLifetime] = useState(DEFAULT_LIFETIME);
  const [singleUse, setSingleUse] = useState(true);

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate(
          { role, expiresInDays: lifetime, maxUses: singleUse ? 1 : null },
          { onSuccess: ({ token }) => onCreated(token) },
        );
      }}
    >
      <div className="flex gap-2">
        <Field className="flex-1">
          <FieldLabel htmlFor="invite-link-role">{t('groups.invites.role')}</FieldLabel>
          <Select value={role} onValueChange={(value) => setRole(value as AssignableMemberRole)}>
            <SelectTrigger id="invite-link-role" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLES.map((option) => (
                <SelectItem key={option} value={option}>
                  {t(`groups.roles.${option}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field className="flex-1">
          <FieldLabel htmlFor="invite-link-lifetime">{t('groups.invites.lifetime')}</FieldLabel>
          <Select value={String(lifetime)} onValueChange={(value) => setLifetime(Number(value))}>
            <SelectTrigger id="invite-link-lifetime" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {INVITE_LIFETIME_DAYS.map((days) => (
                <SelectItem key={days} value={String(days)}>
                  {t('groups.invites.days', { count: days })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field orientation="horizontal">
        <Checkbox id="invite-link-single" checked={singleUse} onCheckedChange={(checked) => setSingleUse(checked === true)} />
        <FieldContent>
          <FieldLabel htmlFor="invite-link-single">{t('groups.invites.singleUse')}</FieldLabel>
          <FieldDescription>{t('groups.invites.singleUseHint')}</FieldDescription>
        </FieldContent>
      </Field>
      {create.isError && (
        <Alert variant="destructive">
          <AlertDescription>{t('errors.generic')}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" variant="outline" disabled={create.isPending}>
        {create.isPending ? <Spinner /> : <Link2Icon />}
        {t('groups.invites.create')}
      </Button>
    </form>
  );
}

// The only time the link is shown: the API keeps just a hash of its token.
function NewInviteLink({ group, url, onDone }: { group: Group; url: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator.share === 'function';

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <div className="flex flex-col gap-3">
      <Alert>
        <AlertDescription>{t('groups.invites.created')}</AlertDescription>
      </Alert>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t('groups.invites.link')}</span>
        {/* Selectable as text too, for a browser without clipboard access. */}
        <code className="rounded-lg bg-muted px-3 py-2 font-mono text-xs break-all select-all">{url}</code>
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          className="flex-1"
          onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true), () => undefined)}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {t(copied ? 'groups.invites.copied' : 'groups.invites.copy')}
        </Button>
        {canShare && (
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            // Closing the share sheet without picking anything rejects; that's not an error to show.
            onClick={() => void navigator.share({ title: group.name, text: t('groups.invites.shareText', { name: group.name }), url }).catch(() => undefined)}
          >
            <Share2Icon />
            {t('groups.invites.share')}
          </Button>
        )}
      </div>
      <Button type="button" onClick={onDone}>
        {t('groups.invites.done')}
      </Button>
    </div>
  );
}

function RevokeInviteDialog({ groupId, invite, onClose }: { groupId: string; invite?: Invite; onClose: () => void }) {
  const { t } = useTranslation();
  const revoke = useRevokeInvite(groupId);

  return (
    <AlertDialog
      open={!!invite}
      onOpenChange={(next) => {
        if (!next && !revoke.isPending) {
          onClose();
          revoke.reset();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('groups.invites.revokeConfirm.title')}</AlertDialogTitle>
          <AlertDialogDescription>{t('groups.invites.revokeConfirm.description')}</AlertDialogDescription>
        </AlertDialogHeader>
        {revoke.isError && (
          <Alert variant="destructive">
            <AlertDescription>{t('errors.generic')}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={revoke.isPending}>{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={revoke.isPending}
            onClick={(event) => {
              event.preventDefault();
              if (invite) {
                revoke.mutate(invite.id, { onSuccess: onClose });
              }
            }}
          >
            {revoke.isPending && <Spinner />}
            {t('groups.invites.revokeConfirm.action')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
