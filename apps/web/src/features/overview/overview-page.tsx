import { WaypointsIcon } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAccounts } from '@/features/accounts/queries';
import { useCategories } from '@/features/categories/queries';
import { useConversionLookup } from '@/features/currencies/queries';
import { useGroupScope } from '@/features/groups/group-context';
import { periodKey, withPeriodParams } from '@/features/period/period';
import { PeriodSwitcher } from '@/features/period/period-switcher';
import { usePagePeriod } from '@/features/period/use-page-period';
import { useProfile } from '@/features/profile/queries';
import { FlowDialog } from './flow-dialog';
import { readOverviewChart, writeOverviewChart, type OverviewChart } from './overview-chart';
import { OVERVIEW_TYPES, type OverviewType, type OverviewViewInput } from './overview-model';
import { PeriodOverview, type SelectableSource } from './period-overview';

export function OverviewPage() {
  const { t } = useTranslation();
  const { group } = useGroupScope();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // Archived ones too: money in a month gone by can belong to one put away since.
  const categories = useCategories(group.id, true);
  const accounts = useAccounts(group.id, true);
  const profile = useProfile();
  const lookup = useConversionLookup();
  const rate = useCallback<OverviewViewInput['rate']>(
    (from, to) => (from === to ? '1' : (lookup(from, to)?.rate ?? null)),
    [lookup],
  );

  // In the URL, so a reload or the back button keeps the period; the same one as on the transactions
  // page — and, while it's a month, the budget.
  const { period, setPeriod, weekStartsOn, strip, periods, onScreen, shown } = usePagePeriod();
  // The tab too. Expenses are where the page opens, and need no parameter.
  const type: OverviewType = params.get('type') === 'income' ? 'income' : 'expense';
  const setType = (next: OverviewType) =>
    setParams(
      (current) => {
        const updated = new URLSearchParams(current);
        if (next === 'expense') {
          updated.delete('type');
        } else {
          updated.set('type', next);
        }
        return updated;
      },
      { replace: true },
    );

  // The columns or the pie, on every period alike, and the one the page opens on next time.
  const [chart, setChart] = useState<OverviewChart>(readOverviewChart);
  const changeChart = (next: OverviewChart) => {
    setChart(next);
    writeOverviewChart(next);
  };

  // The period as one flow, from what came in to what went out, over the page.
  const [flowOpen, setFlowOpen] = useState(false);

  // The period's transactions behind a row. A debt's are its transfers both ways, into it and out of
  // it, while its row adds up one way only: paying it off on the expenses tab, borrowing on income.
  const showTransactions = (source: SelectableSource) => {
    const filter =
      source.kind === 'category' ? `category=${source.category.id}` : `account=${source.account.id}&type=transfer`;
    void navigate(`/g/${group.id}/transactions?${withPeriodParams(new URLSearchParams(), period).toString()}&${filter}`);
  };

  return (
    // Fills the content area instead of growing past it, so only the period below scrolls.
    <section className="flex min-h-0 flex-1 flex-col gap-4">
      <PageHeader title={t('overview.title')}>
        <PeriodSwitcher period={period} shown={shown} weekStartsOn={weekStartsOn} onStep={strip.step} onChange={setPeriod} />
      </PageHeader>

      <Tabs
        value={type}
        onValueChange={(value) => setType(value as OverviewType)}
        className="min-h-0 flex-1 gap-4"
      >
        <div className="flex shrink-0 items-center gap-2">
          <TabsList className="min-w-0 flex-1 md:w-80 md:flex-none">
            {OVERVIEW_TYPES.map((option) => (
              <TabsTrigger key={option} value={option}>
                {t(`overview.tabs.${option}`)}
              </TabsTrigger>
            ))}
          </TabsList>
          {/* Both tabs at once: where the period's money came from and where it went. */}
          <Button variant="outline" className="h-8 shrink-0" onClick={() => setFlowOpen(true)}>
            <WaypointsIcon />
            {t('overview.flow.open')}
          </Button>
        </div>

        <TabsContent value={type} className="flex min-h-0 flex-col">
          {/* Three periods side by side, clipped to the one in the middle, as on the transactions page. */}
          <div {...strip.viewport} className="-mx-2 min-h-0 flex-1 overflow-hidden">
            <div style={strip.track} className="flex h-full w-full">
              {periods.map((panelPeriod, panel) => (
                <PeriodOverview
                  key={periodKey(panelPeriod)}
                  inert={panel !== onScreen}
                  groupId={group.id}
                  period={panelPeriod}
                  type={type}
                  chart={chart}
                  onChartChange={changeChart}
                  categories={categories.data ?? []}
                  accounts={accounts.data ?? []}
                  mainCurrencyId={profile.data?.mainCurrencyId}
                  rate={rate}
                  onSelect={showTransactions}
                />
              ))}
            </div>
          </div>
        </TabsContent>
      </Tabs>

      <FlowDialog
        open={flowOpen}
        onOpenChange={setFlowOpen}
        groupId={group.id}
        period={period}
        categories={categories.data ?? []}
        accounts={accounts.data ?? []}
        mainCurrencyId={profile.data?.mainCurrencyId}
        rate={rate}
        onSelect={showTransactions}
      />
    </section>
  );
}
