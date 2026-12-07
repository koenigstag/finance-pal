import { StarIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AppearanceIcon } from '@/components/appearance/appearance-icon';
import { ReorderGrip } from '@/components/reorder-grip';
import { useCurrencyCodes } from '@/features/currencies/queries';
import { useDragReorder } from '@/lib/drag-reorder';
import { moneySign } from '@/lib/money';
import { useFormatMoney } from '@/lib/use-money';
import { signColor } from '@/lib/money-colors';
import { cn } from '@/lib/utils';
import { accountSections, type AccountSection, type AccountSectionKey } from './account-order';
import type { Account } from './queries';

interface AccountListProps {
  accounts: Account[];
  // Tapping a row: the accounts page opens that account's actions.
  onSelect: (account: Account) => void;
}

/**
 * Accounts with their balances, in a section per account type; empty sections are left out.
 * Debts come as three: what you owe, what you're owed, and what's settled.
 */
export function AccountList({ accounts, onSelect }: AccountListProps) {
  return (
    <div className="flex flex-col gap-4">
      {accountSections(accounts).map((section) => (
        <Section key={section.key} sectionKey={section.key}>
          <AccountRows accounts={section.accounts} onSelect={onSelect} />
        </Section>
      ))}
    </div>
  );
}

interface AccountReorderListProps {
  sections: AccountSection[];
  // Where a row in one of the sections went.
  onMove: (key: AccountSectionKey, from: number, to: number) => void;
}

/**
 * The same sections, with each row taken by its grip instead of opening anything. An account moves
 * among the others in its section: which section it is in follows from the account itself — its
 * kind, and for a debt who owes whom — which is the edit dialog's business, not a drag's.
 */
export function AccountReorderList({ sections, onMove }: AccountReorderListProps) {
  return (
    <div className="flex flex-col gap-4">
      {sections.map((section) => (
        <Section key={section.key} sectionKey={section.key}>
          <ReorderRows accounts={section.accounts} onMove={(from, to) => onMove(section.key, from, to)} />
        </Section>
      ))}
    </div>
  );
}

function Section({ sectionKey, children }: { sectionKey: AccountSectionKey; children: ReactNode }) {
  const { t } = useTranslation();
  const id = `accounts-${sectionKey}`;

  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h2 id={id} className="px-1 text-sm font-medium text-muted-foreground">
        {t(`accounts.groups.${sectionKey}`)}
      </h2>
      {children}
    </section>
  );
}

/** The rows on their own, for a caller that brings its own heading. */
export function AccountRows({ accounts, onSelect }: { accounts: Account[]; onSelect: (account: Account) => void }) {
  return (
    <ul className="divide-y rounded-xl border">
      {accounts.map((account) => (
        <li key={account.id}>
          <AccountRow account={account} onSelect={() => onSelect(account)} />
        </li>
      ))}
    </ul>
  );
}

function ReorderRows({ accounts, onMove }: { accounts: Account[]; onMove: (from: number, to: number) => void }) {
  const { t } = useTranslation();
  const reorder = useDragReorder(accounts.length, onMove);

  return (
    <ul className="divide-y rounded-xl border">
      {accounts.map((account, index) => (
        <li
          key={account.id}
          {...reorder.row(index)}
          // Only the row being carried paints a background — over the rows it passes, and without
          // squaring off the corners of the list it sits in.
          className={cn('flex', reorder.dragging === index && 'rounded-xl bg-background shadow-lg ring-1 ring-border')}
        >
          <ReorderGrip {...reorder.handle(index)} label={t('accounts.reorder.move', { name: account.name })} />
          <AccountRow account={account} className="flex-1" />
        </li>
      ))}
    </ul>
  );
}

interface AccountRowProps {
  account: Account;
  // What opening the row does, where it opens anything: a row being rearranged is only read.
  onSelect?: () => void;
  className?: string;
}

function AccountRow({ account, onSelect, className }: AccountRowProps) {
  const { t } = useTranslation();
  const currencyCodes = useCurrencyCodes();
  const formatAmount = useFormatMoney();
  // Symbols rather than codes (₴, not UAH): shorter, and the list is about the amounts.
  const balance = formatAmount(account.balance, currencyCodes.get(account.currencyId), {
    currencyDisplay: 'narrowSymbol',
  });
  const layout = cn('flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2 text-left', className);
  const content = (
    <>
      <AppearanceIcon icon={account.icon} color={account.color} fallbackIcon="wallet" />
      <p className="flex min-w-0 flex-1 items-center gap-1.5 font-medium">
        <span className="truncate">{account.name}</span>
        {/* Just a marker: favourites are set in the account's sheet. Not on an archived account,
            which no longer starts a new transaction whatever its flag says. */}
        {account.isFavourite && !account.archived && (
          <StarIcon className="size-3.5 shrink-0 fill-amber-400 text-amber-400" aria-label={t('accounts.favourite')} />
        )}
      </p>
      <p className={cn('text-right font-medium tabular-nums', signColor(moneySign(account.balance)))}>{balance}</p>
    </>
  );

  return onSelect ? (
    <button type="button" className={cn(layout, 'hover:bg-muted/50')} onClick={onSelect}>
      {content}
    </button>
  ) : (
    <div className={layout}>{content}</div>
  );
}
