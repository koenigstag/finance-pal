import { ListFilterIcon, PlusIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { TRANSACTION_TYPES } from '@ft/shared-contracts';
import { HeaderTools } from '@/components/header-tools';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAccounts } from '@/features/accounts/queries';
import { useCategories } from '@/features/categories/queries';
import { useGroupScope } from '@/features/groups/group-context';
import { periodKey } from '@/features/period/period';
import { PeriodSwitcher } from '@/features/period/period-switcher';
import { usePagePeriod } from '@/features/period/use-page-period';
import { parseMoneyInput } from '@/lib/money';
import { useRecurringRules, type RecurringRule, type Transaction } from './queries';
import { amountBounds, readAmountCondition } from './amount-filter';
import { DeleteTransactionDialog } from './delete-transaction-dialog';
import { PeriodTransactions } from './period-transactions';
import { PlannedOccurrenceDialog, type PlannedOccurrenceAction } from './planned-occurrence-dialog';
import { TransactionActionsSheet, type TransactionAction } from './transaction-actions-sheet';
import { TransactionDateSheet } from './transaction-date-sheet';
import { TransactionDialog } from './transaction-dialog';
import { isPlannedDay } from './transaction-form-model';
import { NO_CATEGORY, TransactionFiltersSheet, type TransactionFilterValues } from './transaction-filters-sheet';

type TransactionType = (typeof TRANSACTION_TYPES)[number];

// Which URL parameter holds each filter.
const FILTER_PARAMS: Record<keyof TransactionFilterValues, string> = {
  search: 'q',
  accountId: 'account',
  type: 'type',
  categoryId: 'category',
  amountCondition: 'amountIs',
  amount: 'amount',
  amountTo: 'amountTo',
};

export function TransactionsPage() {
  const { t } = useTranslation();
  const { group, ability } = useGroupScope();
  const [params, setParams] = useSearchParams();
  // Archived ones too, as with the categories: a transaction on an account that has since been put
  // away still says which one, here and in its sheet, and keeps the currency its amounts are in.
  const accounts = useAccounts(group.id, true);
  // Archived ones too: a transaction filed under a category that has since been put away still
  // says which one, here and in its sheet, and the filters can still go looking through it.
  const categories = useCategories(group.id, true);
  const rules = useRecurringRules(group.id);
  const rulesById = useMemo(() => new Map((rules.data ?? []).map((rule) => [rule.id, rule])), [rules.data]);
  const [dialog, setDialog] = useState<{
    open: boolean;
    transaction?: Transaction;
    template?: Transaction;
    rule?: RecurringRule;
  }>({ open: false });
  const [sheet, setSheet] = useState<{ open: boolean; transaction?: Transaction }>({ open: false });
  const [deleting, setDeleting] = useState<{ open: boolean; transaction?: Transaction }>({ open: false });
  const [dating, setDating] = useState<{ open: boolean; transaction?: Transaction }>({ open: false });
  // Add now or Skip, for the occurrence a series is waiting on.
  const [settling, setSettling] = useState<{ open: boolean; action: PlannedOccurrenceAction; transaction?: Transaction }>({
    open: false,
    action: 'skip',
  });
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Filters live in the URL, so a reload, the back button or a shared link keep them. The period
  // does too, and is the one the overview is on — and while it's a month, the budget as well.
  const { period, setPeriod, weekStartsOn, strip, periods, onScreen, shown } = usePagePeriod();
  const accountId = params.get('account') ?? undefined;
  const categoryId = params.get('category') ?? undefined;
  const typeParam = params.get('type');
  const type = TRANSACTION_TYPES.includes(typeParam as TransactionType) ? (typeParam as TransactionType) : undefined;
  const search = params.get('q') ?? '';
  // Amounts are read as the sheet writes them, so a hand-edited link can't put one the API refuses.
  const amountCondition = readAmountCondition(params.get('amountIs'));
  const amount = parseMoneyInput(params.get('amount') ?? '') ?? undefined;
  const amountTo = parseMoneyInput(params.get('amountTo') ?? '') ?? undefined;
  const amountFilter = useMemo(
    () => amountBounds({ condition: amountCondition, amount, amountTo }),
    [amountCondition, amount, amountTo],
  );

  // Sets or clears URL parameters in one navigation; undefined or '' clears.
  const updateParams = (patch: Record<string, string | undefined>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [name, value] of Object.entries(patch)) {
          if (value) {
            next.set(name, value);
          } else {
            next.delete(name);
          }
        }
        return next;
      },
      { replace: true },
    );


  const filterValues: TransactionFilterValues = { search, accountId, type, categoryId, amountCondition, amount, amountTo };
  const onFiltersChange = (patch: Partial<TransactionFilterValues>) =>
    updateParams(
      Object.fromEntries(
        Object.entries(patch).map(([name, value]) => [FILTER_PARAMS[name as keyof TransactionFilterValues], value]),
      ),
    );


  // The amount is one filter, whatever it's compared by.
  const activeFilterCount = [search, accountId, categoryId, type, Object.keys(amountFilter).length > 0].filter(Boolean)
    .length;
  const canCreate = ability.can('create', 'Transaction');
  const canUpdate = ability.can('update', 'Transaction');
  const canDelete = ability.can('delete', 'Transaction');
  // Delete on a planned occurrence ends its series (see TransactionActionsSheet).
  const canDeleteSeries = ability.can('delete', 'RecurringRule');
  // The running series a transaction is an occurrence of, if any.
  const ruleOf = (transaction?: Transaction) =>
    transaction?.recurringRuleId ? rulesById.get(transaction.recurringRuleId) : undefined;

  const onAction = (action: TransactionAction, transaction: Transaction) => {
    setSheet((current) => ({ ...current, open: false }));
    if (action === 'edit') {
      // A planned occurrence stands for its series: editing it edits the series from there on.
      // Anything recorded today or before is edited as itself, which no series edit ever touches.
      const rule = isPlannedDay(transaction.date) ? ruleOf(transaction) : undefined;
      setDialog(rule ? { open: true, rule } : { open: true, transaction });
    } else if (action === 'date') {
      setDating({ open: true, transaction });
    } else if (action === 'add-now' || action === 'skip') {
      setSettling({ open: true, action, transaction });
    } else if (action === 'duplicate') {
      setDialog({ open: true, template: transaction });
    } else {
      setDeleting({ open: true, transaction });
    }
  };

  return (
    // Fills the content area instead of growing past it, so only the list below scrolls.
    <section className="flex min-h-0 flex-1 flex-col gap-4">
      <PageHeader
        title={t('transactions.title')}
        action={canCreate ? { label: t('transactions.new'), icon: PlusIcon, onClick: () => setDialog({ open: true }) } : undefined}
      >
        <PeriodSwitcher
          period={period}
          shown={shown}
          weekStartsOn={weekStartsOn}
          onStep={strip.step}
          onChange={setPeriod}
        />
      </PageHeader>

      <HeaderTools>
        <Button
          variant="ghost"
          size="icon"
          aria-label={
            activeFilterCount > 0
              ? t('transactions.filters.openActive', { count: activeFilterCount })
              : t('transactions.filters.title')
          }
          onClick={() => setFiltersOpen(true)}
          className="relative"
        >
          <ListFilterIcon />
          {activeFilterCount > 0 && (
            <Badge aria-hidden className="absolute -top-1.5 -right-1.5 h-5 min-w-5 px-1.5">
              {activeFilterCount}
            </Badge>
          )}
        </Button>
      </HeaderTools>

      {/*
        The strip: three periods side by side, clipped to the one in the middle. The negative
        margin pays for the padding inside each panel, so the rows stay as wide as the page while
        a gutter opens between one period and the next as the strip is dragged across.
      */}
      <div {...strip.viewport} className="-mx-2 min-h-0 flex-1 overflow-hidden">
        <div style={strip.track} className="flex h-full w-full">
          {periods.map((panelPeriod, panel) => (
            <PeriodTransactions
              key={periodKey(panelPeriod)}
              // The periods waiting either side are to be seen, not read out or tabbed
              // through: only the one on screen is part of the page.
              inert={panel !== onScreen}
              groupId={group.id}
              period={panelPeriod}
              accountId={accountId}
              categoryId={categoryId === NO_CATEGORY ? undefined : categoryId}
              uncategorized={categoryId === NO_CATEGORY}
              type={type}
              search={search}
              amountBounds={amountFilter}
              accounts={accounts.data ?? []}
              categories={categories.data ?? []}
              rules={rules.data ?? []}
              onSelect={canUpdate || canCreate || canDelete ? (transaction) => setSheet({ open: true, transaction }) : undefined}
            />
          ))}
        </div>
      </div>

      <TransactionFiltersSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        values={filterValues}
        onChange={onFiltersChange}
        onReset={() =>
          updateParams(Object.fromEntries(Object.values(FILTER_PARAMS).map((param) => [param, undefined])))
        }
        accounts={accounts.data ?? []}
        categories={categories.data ?? []}
      />

      <TransactionActionsSheet
        transaction={sheet.transaction}
        rule={ruleOf(sheet.transaction)}
        accounts={accounts.data ?? []}
        categories={categories.data ?? []}
        open={sheet.open}
        onOpenChange={(open) => setSheet((current) => ({ ...current, open }))}
        canUpdate={canUpdate}
        canCreate={canCreate}
        canDelete={canDelete}
        canDeleteSeries={canDeleteSeries}
        onAction={onAction}
      />

      <DeleteTransactionDialog
        groupId={group.id}
        transaction={deleting.transaction}
        rule={ruleOf(deleting.transaction)}
        open={deleting.open}
        onOpenChange={(open) => setDeleting((current) => ({ ...current, open }))}
      />

      <PlannedOccurrenceDialog
        groupId={group.id}
        transaction={settling.transaction}
        action={settling.action}
        open={settling.open}
        onOpenChange={(open) => setSettling((current) => ({ ...current, open }))}
      />

      <TransactionDateSheet
        groupId={group.id}
        transaction={dating.transaction}
        rule={ruleOf(dating.transaction)}
        accounts={accounts.data ?? []}
        open={dating.open}
        onOpenChange={(open) => setDating((current) => ({ ...current, open }))}
      />

      <TransactionDialog
        groupId={group.id}
        transaction={dialog.transaction}
        rule={dialog.rule}
        template={dialog.template}
        defaultAccountId={accountId}
        open={dialog.open}
        onOpenChange={(open) => setDialog((current) => ({ ...current, open }))}
      />
    </section>
  );
}
