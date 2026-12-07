import { startOfDay } from 'date-fns';
import { ArrowLeftIcon, WaypointsIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { QueryError } from '@/components/query-error';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Spinner } from '@/components/ui/spinner';
import type { Account } from '@/features/accounts/queries';
import type { Category } from '@/features/categories/queries';
import { useCurrencyCodes } from '@/features/currencies/queries';
import { formatPeriod, periodKey, type Period } from '@/features/period/period';
import { moneySign } from '@/lib/money';
import { useBalanceColor, useFormatMoney } from '@/lib/use-money';
import { FlowChart } from './flow-chart';
import { buildFlow } from './flow-model';
import { Stat, type SelectableSource } from './period-overview';
import { buildOverview, type OverviewViewInput } from './overview-model';
import { useOverviewDays } from './queries';

interface FlowDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  // The period the overview is on.
  period: Period;
  categories: Category[];
  accounts: Account[];
  mainCurrencyId: number | undefined;
  rate: OverviewViewInput['rate'];
  onSelect: (source: SelectableSource) => void;
}

/**
 * The overview's period as one flow, from what came in to what went out: full screen on phones, a
 * wide dialog from sm up. Back closes it, onto the overview where it was opened.
 */
export function FlowDialog({ open, onOpenChange, period, ...props }: FlowDialogProps) {
  const { t, i18n } = useTranslation();
  const periodName = formatPeriod(period, i18n.language, t('period.allTime'));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex flex-col max-sm:top-0 max-sm:h-svh max-sm:max-h-svh max-sm:rounded-none max-sm:pt-[calc(1rem+env(safe-area-inset-top))] sm:h-[min(90svh,48rem)] sm:max-w-3xl"
      >
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" className="-ml-2" aria-label={t('common.back')} onClick={() => onOpenChange(false)}>
              <ArrowLeftIcon />
            </Button>
            <div className="min-w-0 flex-1 text-left">
              <DialogTitle className="truncate">{t('overview.flow.title')}</DialogTitle>
              <DialogDescription className="truncate">{periodName}</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <FlowBody period={period} periodName={periodName} {...props} />
      </DialogContent>
    </Dialog>
  );
}

function FlowBody({
  groupId,
  period,
  periodName,
  categories,
  accounts,
  mainCurrencyId,
  rate,
  onSelect,
}: Omit<FlowDialogProps, 'open' | 'onOpenChange'> & { periodName: string }) {
  const { t } = useTranslation();
  const currencyCodes = useCurrencyCodes();
  // The overview has the period already: this is the same query, answered from what it holds.
  const days = useOverviewDays(groupId, period);
  const key = periodKey(period);
  const today = startOfDay(new Date()).getTime();
  const view = useMemo(
    () =>
      days.data && mainCurrencyId !== undefined
        ? buildOverview({ days: days.data, period, now: new Date(today), categories, accounts, mainCurrencyId, rate })
        : null,
    // The key stands for the period: a new object for the same days changes nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [days.data, key, today, categories, accounts, mainCurrencyId, rate],
  );
  const graph = useMemo(() => (view ? buildFlow(view) : null), [view]);
  const formatAmount = useFormatMoney();
  const balanceColor = useBalanceColor();
  const money = (amount: string) =>
    formatAmount(amount, currencyCodes.get(mainCurrencyId ?? -1), { currencyDisplay: 'narrowSymbol' });

  if (days.isPending || (days.isSuccess && !graph)) {
    return <Spinner className="mx-auto size-6 text-muted-foreground" />;
  }
  if (days.isError || !view || !graph) {
    return <QueryError onRetry={() => void days.refetch()} />;
  }

  const sign = moneySign(graph.net);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {/* Each as wide as its figure needs, which never wraps: one too wide for the row moves under it. */}
      <dl className="flex shrink-0 flex-wrap gap-2">
        <Stat label={t('overview.tabs.income')} value={money(graph.income)} />
        <Stat label={t('overview.tabs.expense')} value={money(graph.expense)} />
        <Stat
          label={t(sign < 0 ? 'overview.flow.deficit' : 'overview.flow.surplus')}
          value={money(sign < 0 ? graph.net.slice(1) : graph.net)}
          valueClassName={balanceColor(graph.net)}
        />
      </dl>
      {graph.nodes.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <WaypointsIcon />
            </EmptyMedia>
            <EmptyTitle>{t('overview.flow.empty')}</EmptyTitle>
            <EmptyDescription>{t('overview.empty.description')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <FlowChart graph={graph} money={money} label={t('overview.flow.chartLabel', { period: periodName })} onSelect={onSelect} />
      )}
      {view.missingCurrencyIds.length > 0 && (
        <Alert className="shrink-0">
          <AlertDescription>
            {t('overview.missingRates', {
              codes: view.missingCurrencyIds.map((id) => currencyCodes.get(id) ?? '?').join(', '),
            })}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
