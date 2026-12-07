import { ExternalLinkIcon, LinkIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react';
import { observer } from 'mobx-react-lite';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { defineAbilityFor } from '@ft/shared-contracts';
import { QueryError } from '@/components/query-error';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useAccounts, type Account } from '@/features/accounts/queries';
import { useCurrencies } from '@/features/currencies/queries';
import type { Group } from '@/features/groups/queries';
import { useMembers } from '@/features/groups/queries';
import { ApiError } from '@/lib/api/client';
import { useFormatBalance } from '@/lib/use-money';
import { useStores } from '@/stores/stores-context';
import {
  choiceOf,
  linkOf,
  useConnectMonobank,
  useDisconnectMonobank,
  useLinkMonobank,
  useMonobank,
  useReplaceMonobankToken,
  useSyncMonobank,
  type LinkChoice,
  type MonobankAccount,
  type MonobankConnection,
} from './queries';

// Where a person gets their token: monobank's own page, signed in with the app's QR code.
export const MONOBANK_TOKEN_URL = 'https://api.monobank.ua/';

/**
 * Monobank in a group's settings: connecting it with a personal token, choosing where each card
 * and jar is synced, and how the sync is doing. Everyone in the group sees what's connected;
 * whoever connected it, and the owners and admins, change it.
 */
export const GroupMonobank = observer(function GroupMonobank({ group, open }: { group: Group; open: boolean }) {
  const { t } = useTranslation();
  const { session } = useStores();
  const overview = useMonobank(group.id, open);
  const members = useMembers(group.id, open);

  const ability = defineAbilityFor({ role: group.role, archived: group.archivedAt !== null });
  const canConnect = ability.can('create', 'Transaction');
  const me = session.session?.user.id;
  const manages = (connection: MonobankConnection) => connection.userId === me || group.role === 'owner' || group.role === 'admin';
  const emailOf = (userId: string) => members.data?.find((member) => member.userId === userId)?.email;

  return (
    <div className="flex flex-1 flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('monobank.description')}</p>

      {overview.isPending ? (
        <Spinner className="mx-auto size-6 text-muted-foreground" />
      ) : overview.isError ? (
        <QueryError onRetry={() => void overview.refetch()} />
      ) : (
        <>
          {!overview.data.available && (
            <Alert>
              <AlertTitle>{t('monobank.unavailable.title')}</AlertTitle>
              <AlertDescription>{t('monobank.unavailable.description')}</AlertDescription>
            </Alert>
          )}

          {overview.data.connections.map((connection) => (
            <ConnectionCard
              key={connection.id}
              group={group}
              connection={connection}
              manages={manages(connection) && group.archivedAt === null}
              connectedBy={connection.userId === me ? t('monobank.connectedByYou') : t('monobank.connectedBy', { email: emailOf(connection.userId) ?? '…' })}
            />
          ))}

          {overview.data.available &&
            (canConnect ? (
              <ConnectForm groupId={group.id} first={overview.data.connections.length === 0} />
            ) : (
              <p className="text-sm text-muted-foreground">
                {group.archivedAt !== null ? t('monobank.archivedGroup') : t('monobank.readOnly')}
              </p>
            ))}
        </>
      )}
    </div>
  );
});

function TokenField({ id, value, onChange, error }: { id: string; value: string; onChange: (value: string) => void; error?: string }) {
  const { t } = useTranslation();
  return (
    <Field data-invalid={!!error}>
      <FieldLabel htmlFor={id}>{t('monobank.token')}</FieldLabel>
      <Input
        id={id}
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={value}
        aria-invalid={!!error}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldDescription>
        {t('monobank.tokenHelp')}{' '}
        <a className="inline-flex items-center gap-1 underline underline-offset-4" href={MONOBANK_TOKEN_URL} target="_blank" rel="noreferrer">
          api.monobank.ua
          <ExternalLinkIcon className="size-3" />
        </a>
      </FieldDescription>
      {error && <FieldError>{error}</FieldError>}
    </Field>
  );
}

// What went wrong with a token, in the person's language rather than the API's English.
function useTokenError(error: unknown): string | undefined {
  const { t } = useTranslation();
  if (!error) {
    return undefined;
  }
  const status = error instanceof ApiError ? error.status : 0;
  switch (status) {
    case 400:
      return t('monobank.errors.token');
    case 409:
      return t('monobank.errors.connected');
    case 502:
      return t('monobank.errors.unavailable');
    case 503:
      return t('monobank.unavailable.description');
    default:
      return t('errors.generic');
  }
}

function ConnectForm({ groupId, first }: { groupId: string; first: boolean }) {
  const { t } = useTranslation();
  const connect = useConnectMonobank(groupId);
  const [token, setToken] = useState('');
  const error = useTokenError(connect.error);
  const trimmed = token.trim();

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed) {
          connect.mutate(trimmed, { onSuccess: () => setToken('') });
        }
      }}
    >
      <p className="font-medium">{first ? t('monobank.connect') : t('monobank.connectAnother')}</p>
      <FieldGroup>
        <TokenField
          id="monobank-token"
          value={token}
          onChange={(value) => {
            setToken(value);
            connect.reset();
          }}
          error={error}
        />
      </FieldGroup>
      <p className="text-xs text-muted-foreground">{t('monobank.tokenPrivacy')}</p>
      <Button type="submit" disabled={!trimmed || connect.isPending}>
        {connect.isPending ? <Spinner /> : <LinkIcon />}
        {t('monobank.connectAction')}
      </Button>
    </form>
  );
}

function ConnectionCard({
  group,
  connection,
  manages,
  connectedBy,
}: {
  group: Group;
  connection: MonobankConnection;
  manages: boolean;
  connectedBy: string;
}) {
  const { t, i18n } = useTranslation();
  const accounts = useAccounts(group.id);
  const link = useLinkMonobank(group.id);
  const sync = useSyncMonobank(group.id);
  const [disconnecting, setDisconnecting] = useState(false);
  // What the form says, card by card, until it's saved.
  const [draft, setDraft] = useState<Record<string, LinkChoice>>({});

  const choices = (account: MonobankAccount) => draft[account.id] ?? choiceOf(account);
  const changed = connection.accounts.filter((account) => choices(account) !== choiceOf(account));
  // An account takes one card or jar: one chosen for another isn't offered again.
  const taken = new Set(connection.accounts.map(choices).filter((choice) => choice !== 'none' && choice !== 'new'));
  const accountsById = useMemo(() => new Map((accounts.data ?? []).map((account) => [account.id, account])), [accounts.data]);
  const format = (iso: string) => new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

  const save = () =>
    link.mutate(
      { connectionId: connection.id, accounts: changed.map((account) => ({ id: account.id, link: linkOf(choices(account)) })) },
      { onSuccess: () => setDraft({}) },
    );

  return (
    <section className="flex flex-col gap-3 rounded-lg border p-3" aria-label={connection.clientName}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{connection.clientName}</p>
          <p className="truncate text-sm text-muted-foreground">{connectedBy}</p>
        </div>
        <StatusBadge connection={connection} />
      </div>

      {connection.status !== 'active' && connection.lastError && (
        <Alert variant={connection.status === 'token_invalid' ? 'destructive' : 'default'}>
          <AlertDescription>
            {connection.status === 'token_invalid' ? t('monobank.tokenInvalid') : t('monobank.failing', { error: connection.lastError })}
          </AlertDescription>
        </Alert>
      )}
      {connection.status === 'token_invalid' && manages && <ReplaceToken groupId={group.id} connection={connection} />}

      <ul className="flex flex-col divide-y">
        {connection.accounts.map((account) => (
          <AccountRow
            key={account.id}
            account={account}
            choice={choices(account)}
            linked={account.accountId ? accountsById.get(account.accountId) : undefined}
            candidates={(accounts.data ?? []).filter(
              (candidate) =>
                !candidate.archived && (!taken.has(candidate.id) || choices(account) === candidate.id),
            )}
            manages={manages}
            syncedUntil={account.syncedUntil ? format(account.syncedUntil) : null}
            onChoose={(choice) => setDraft((current) => ({ ...current, [account.id]: choice }))}
          />
        ))}
      </ul>

      {link.isError && (
        <Alert variant="destructive">
          <AlertDescription>{link.error instanceof ApiError && link.error.status === 400 ? link.error.message : t('errors.generic')}</AlertDescription>
        </Alert>
      )}

      {manages && (
        <div className="flex flex-wrap gap-2">
          {changed.length > 0 ? (
            <>
              <Button variant="outline" className="flex-1" onClick={() => setDraft({})} disabled={link.isPending}>
                {t('common.cancel')}
              </Button>
              <Button className="flex-1" onClick={save} disabled={link.isPending}>
                {link.isPending && <Spinner />}
                {t('common.save')}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                className="flex-1"
                disabled={sync.isPending || connection.status === 'token_invalid' || !connection.accounts.some((account) => account.accountId)}
                onClick={() => sync.mutate(connection.id)}
              >
                {sync.isPending ? <Spinner /> : <RefreshCwIcon />}
                {t('monobank.syncNow')}
              </Button>
              <Button variant="outline" className="text-destructive" onClick={() => setDisconnecting(true)}>
                <Trash2Icon />
                {t('monobank.disconnect')}
              </Button>
            </>
          )}
        </div>
      )}
      {sync.isSuccess && changed.length === 0 && <p className="text-sm text-muted-foreground">{t('monobank.syncRequested')}</p>}

      <DisconnectDialog groupId={group.id} connection={disconnecting ? connection : null} onClose={() => setDisconnecting(false)} />
    </section>
  );
}

function StatusBadge({ connection }: { connection: MonobankConnection }) {
  const { t } = useTranslation();
  if (connection.status === 'active') {
    return <Badge variant="secondary">{t('monobank.status.active')}</Badge>;
  }
  return <Badge variant="destructive">{t(`monobank.status.${connection.status}`)}</Badge>;
}

function AccountRow({
  account,
  choice,
  linked,
  candidates,
  manages,
  syncedUntil,
  onChoose,
}: {
  account: MonobankAccount;
  choice: LinkChoice;
  linked: Account | undefined;
  candidates: Account[];
  manages: boolean;
  syncedUntil: string | null;
  onChoose: (choice: LinkChoice) => void;
}) {
  const { t } = useTranslation();
  const formatBalance = useFormatBalance();
  const currencies = useCurrencies();
  const currencyId = currencies.data?.find((currency) => currency.code === account.currency)?.id;
  const sameCurrency = candidates.filter((candidate) => candidate.currencyId === currencyId);
  const kind = account.kind === 'jar' ? t('monobank.jar') : t('monobank.card');
  const unsupported = account.currency === null || (currencies.data !== undefined && currencyId === undefined);

  // What the row says under the name: where it goes, and how far it's been read.
  const status =
    account.closed
      ? t('monobank.closed')
      : choice !== choiceOf(account)
        ? null
        : linked
          ? syncedUntil
            ? t('monobank.syncedUntil', { date: syncedUntil })
            : t('monobank.waiting')
          : null;

  return (
    <li className="flex flex-col gap-2 py-2">
      <div className="flex items-baseline gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{account.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {kind}
            {status && ` · ${status}`}
          </p>
        </div>
        {account.currency && <span className="shrink-0 text-sm tabular-nums">{formatBalance(account.balance, account.currency)}</span>}
      </div>
      {manages && !account.closed && !unsupported ? (
        <Select value={choice} onValueChange={onChoose}>
          <SelectTrigger className="w-full" aria-label={t('monobank.syncInto', { name: account.name })}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{t('monobank.link.none')}</SelectItem>
            <SelectItem value="new">{account.kind === 'jar' ? t('monobank.link.newSavings') : t('monobank.link.new')}</SelectItem>
            {sameCurrency.length > 0 && <SelectSeparator />}
            {sameCurrency.map((candidate) => (
              <SelectItem key={candidate.id} value={candidate.id}>
                {candidate.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <p className="text-sm">
          {unsupported ? t('monobank.unsupportedCurrency') : linked ? t('monobank.syncedInto', { name: linked.name }) : t('monobank.link.none')}
        </p>
      )}
      {manages && choice !== choiceOf(account) && choice !== 'none' && (
        <p className="text-xs text-muted-foreground">{choice === 'new' ? t('monobank.link.newHint') : t('monobank.link.existingHint')}</p>
      )}
    </li>
  );
}

function ReplaceToken({ groupId, connection }: { groupId: string; connection: MonobankConnection }) {
  const { t } = useTranslation();
  const replace = useReplaceMonobankToken(groupId);
  const [token, setToken] = useState('');
  const error = useTokenError(replace.error);
  const trimmed = token.trim();

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed) {
          replace.mutate({ connectionId: connection.id, token: trimmed }, { onSuccess: () => setToken('') });
        }
      }}
    >
      <TokenField
        id={`monobank-token-${connection.id}`}
        value={token}
        onChange={(value) => {
          setToken(value);
          replace.reset();
        }}
        error={error}
      />
      <Button type="submit" disabled={!trimmed || replace.isPending}>
        {replace.isPending && <Spinner />}
        {t('monobank.replaceToken')}
      </Button>
    </form>
  );
}

function DisconnectDialog({ groupId, connection, onClose }: { groupId: string; connection: MonobankConnection | null; onClose: () => void }) {
  const { t } = useTranslation();
  const remove = useDisconnectMonobank(groupId);

  return (
    <AlertDialog
      open={!!connection}
      onOpenChange={(next) => {
        if (!next && !remove.isPending) {
          onClose();
          remove.reset();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('monobank.disconnectConfirm.title', { name: connection?.clientName ?? '' })}</AlertDialogTitle>
          <AlertDialogDescription>{t('monobank.disconnectConfirm.description')}</AlertDialogDescription>
        </AlertDialogHeader>
        {remove.isError && (
          <Alert variant="destructive">
            <AlertDescription>{t('errors.generic')}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={remove.isPending}
            onClick={(event) => {
              event.preventDefault();
              if (connection) {
                remove.mutate(connection.id, { onSuccess: onClose });
              }
            }}
          >
            {remove.isPending && <Spinner />}
            {t('monobank.disconnectConfirm.action')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
