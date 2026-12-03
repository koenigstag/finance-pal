import { startOfDay } from 'date-fns';
import { ChartColumnIcon, ChartPieIcon, ChevronDownIcon } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppearanceIcon } from '@/components/appearance/appearance-icon';
import { PAGE_BOTTOM_SPACE } from '@/components/page-header';
import { QueryError } from '@/components/query-error';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { Account } from '@/features/accounts/queries';
import type { Category } from '@/features/categories/queries';
import { buildBudgetView, type MonthBalance } from '@/features/budget/budget-model';
import { useBudgets, useBudgetTotals } from '@/features/budget/queries';
import { useCurrencyCodes } from '@/features/currencies/queries';
import { formatPeriod, periodHasDay, periodKey, type Period } from '@/features/period/period';
import { todayInput } from '@/lib/dates';
import { formatMoney, moneySign } from '@/lib/money';
import { signColor } from '@/lib/money-colors';
import { cn } from '@/lib/utils';
import type { OverviewChart } from './overview-chart';
import {
  buildOverview,
  foldRows,
  NEUTRAL_COLOR,
  sourceColor,
  type OverviewRow,
  type OverviewSource,
  type OverviewType,
  type OverviewViewInput,
} from './overview-model';
import { PeriodChart } from './period-chart';
import { PieChart } from './pie-chart';
import { useOverviewDays } from './queries';

// What a row can lead to: a category, or a debt. Money with no category has nowhere to go.
export type SelectableSource = Exclude<OverviewSource, { kind: 'none' }>;

interface PeriodOverviewProps {
  groupId: string;
  // The period this panel is about.
  period: Period;
  type: OverviewType;
  // The columns or the pie, the same on every panel.
  chart: OverviewChart;
  onChartChange: (chart: OverviewChart) => void;
  categories: Category[];
  accounts: Account[];
  // The signed-in person's, which everything is in; unknown while loading.
  mainCurrencyId: number | undefined;
  rate: OverviewViewInput['rate'];
  // A category's or a debt's row leads to the transactions behind it.
  onSelect: (source: SelectableSource) => void;
  // Set on a panel waiting off to the side: it can be seen, but not read out or tabbed into.
  inert?: boolean;
}

/**
 * One period of the overview, scrolling on its own: what was spent, or received, day by day (or
 * month by month, over a year), what that comes to on average and in all, and how it divides between
 * categories and debts.
 */
export function PeriodOverview({
  groupId,
  period,
  type,
  chart,
  onChartChange,
  categories,
  accounts,
  mainCurrencyId,
  rate,
  onSelect,
  inert,
}: PeriodOverviewProps) {
  const { t, i18n } = useTranslation();
  const currencyCodes = useCurrencyCodes();
  const key = periodKey(period);
  const days = useOverviewDays(groupId, period);
  // The start of today: the averages move on with the date, not with every render.
  const today = startOfDay(new Date()).getTime();
  const isThisMonth = period.kind === 'month' && periodHasDay(period, todayInput());
  // The balance row's forecast goes by the budget, which only the month under way needs.
  const monthKey = period.kind === 'all' ? '' : period.from.slice(0, 7);
  const budgetLines = useBudgets(groupId, monthKey, isThisMonth);
  const budgetTotals = useBudgetTotals(groupId, monthKey, isThisMonth);

  const view = useMemo(
    () =>
      days.data && mainCurrencyId !== undefined
        ? buildOverview({ days: days.data, period, now: new Date(today), categories, accounts, mainCurrencyId, rate })
        : null,
    // The key stands for the period: a new object for the same days changes nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [days.data, key, today, categories, accounts, mainCurrencyId, rate],
  );
  const budget = useMemo(
    () =>
      isThisMonth && budgetLines.data && budgetTotals.data
        ? buildBudgetView({
            lines: budgetLines.data,
            totals: budgetTotals.data,
            categories,
            accounts,
            mainCurrencyId,
            rate,
            current: true,
          })
        : null,
    [isThisMonth, budgetLines.data, budgetTotals.data, categories, accounts, mainCurrencyId, rate],
  );
  const missingCurrencyIds = [...new Set([...(view?.missingCurrencyIds ?? []), ...(budget?.missingCurrencyIds ?? [])])];
  const tab = view?.[type];
  const money = (amount: string) =>
    formatMoney(amount, currencyCodes.get(mainCurrencyId ?? -1), i18n.language, { currencyDisplay: 'narrowSymbol' });
  const sources = useMemo(() => new Map(tab?.rows.map((row) => [row.key, row.source])), [tab]);
  const nameOf = (source: OverviewSource | undefined) =>
    source?.kind === 'category' ? source.category.name : source?.kind === 'debt' ? source.account.name : t('overview.noCategory');
  const periodName = formatPeriod(period, i18n.language, t('period.allTime'));
  // The averages say little of a single day, and the week's is what a week adds up to anyway.
  const averages = period.kind === 'day' ? [] : period.kind === 'week' ? (['perDay'] as const) : (['perDay', 'perWeek'] as const);

  return (
    <div inert={inert} className={cn('w-full shrink-0 overflow-y-auto px-2 scrollbar-none', PAGE_BOTTOM_SPACE)}>
      {days.isPending || (days.isSuccess && !view) ? (
        <Spinner className="mx-auto size-6 text-muted-foreground" />
      ) : days.isError || !view || !tab ? (
        <QueryError onRetry={() => void days.refetch()} />
      ) : (
        <div className="flex flex-col gap-6">
          {budget?.balance && <Balance balance={budget.balance} money={money} />}
          {tab.rows.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ChartColumnIcon />
                </EmptyMedia>
                <EmptyTitle>{t(`overview.empty.${type}`)}</EmptyTitle>
                <EmptyDescription>{t('overview.empty.description')}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <>
              {/* The switch under whichever chart is shown, which are as tall as each other, so it stays put. */}
              <div className="flex flex-col gap-3">
                {chart === 'pie' ? (
                  <PieChart
                    // A segment picked on one tab means nothing on the other.
                    key={type}
                    rows={tab.rows}
                    total={tab.total}
                    totalLabel={t(`overview.total.${period.kind}`)}
                    nameOf={nameOf}
                    money={money}
                    label={t(`overview.pieLabel.${type}`, { period: periodName })}
                    onSelect={onSelect}
                  />
                ) : (
                  <PeriodChart
                    // A column picked on one tab means nothing on the other.
                    key={type}
                    columns={tab.columns}
                    unit={view.unit}
                    today={view.todayColumn}
                    colorOf={(key) => {
                      const source = sources.get(key);
                      return source ? sourceColor(source) : NEUTRAL_COLOR;
                    }}
                    nameOf={(key) => nameOf(sources.get(key))}
                    money={money}
                    label={t(`overview.chartLabel.${type}.${view.unit}`, { period: periodName })}
                  />
                )}
                <ToggleGroup
                  type="single"
                  variant="outline"
                  aria-label={t('overview.chart.label')}
                  className="self-center"
                  value={chart}
                  // Deselecting the one shown reports ''; one chart is always shown.
                  onValueChange={(value) => value && onChartChange(value as OverviewChart)}
                >
                  <ToggleGroupItem value="columns">
                    <ChartColumnIcon />
                    {t(`overview.chart.columns.${view.unit}`)}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="pie">
                    <ChartPieIcon />
                    {t('overview.chart.pie')}
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
              {/* Each as wide as its figure needs, which never wraps: one too wide for the row moves under it. */}
              <dl className="flex flex-wrap gap-2">
                {averages.map((average) => (
                  <Stat key={average} label={t(`overview.${average}`)} value={tab[average] === null ? '—' : money(tab[average])} />
                ))}
                <Stat label={t(`overview.total.${period.kind}`)} value={money(tab.total)} />
              </dl>
              <Rows rows={tab.rows} money={money} nameOf={nameOf} onSelect={onSelect} />
            </>
          )}
          {missingCurrencyIds.length > 0 && (
            <Alert>
              <AlertDescription>
                {t('overview.missingRates', {
                  codes: missingCurrencyIds.map((id) => currencyCodes.get(id) ?? '?').join(', '),
                })}
              </AlertDescription>
            </Alert>
          )}
        </div>
      )}
    </div>
  );
}

// Where the month started and where it's headed, side by side, each figure under its name.
function Balance({ balance, money }: { balance: MonthBalance; money: (amount: string) => string }) {
  const { t } = useTranslation();
  const items = [
    { key: 'start', label: t('overview.balance.start'), amount: balance.start },
    { key: 'forecast', label: t('overview.balance.forecast'), amount: balance.forecast },
  ];

  return (
    // The figures never wrap: in a window too narrow for both, the forecast moves under the start.
    <dl className="flex flex-wrap justify-between gap-x-4 gap-y-2 rounded-xl border bg-muted/40 px-4 py-3">
      {items.map(({ key, label, amount }) => (
        <div key={key} className="flex flex-col gap-0.5 last:ml-auto last:items-end last:text-right">
          <dt className="text-sm whitespace-nowrap text-muted-foreground">{label}</dt>
          <dd className={cn('font-medium whitespace-nowrap tabular-nums', signColor(moneySign(amount)))}>{money(amount)}</dd>
        </div>
      ))}
    </dl>
  );
}

// Stacked rather than side by side: the label above, the figure under it.
export function Stat({ label, value, valueClassName }: { label: string; value: string; valueClassName?: string }) {
  return (
    <div className="flex flex-auto flex-col gap-0.5 rounded-xl border px-3 py-2">
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('text-sm font-medium whitespace-nowrap tabular-nums', valueClassName)}>{value}</dd>
    </div>
  );
}

function Rows({
  rows,
  money,
  nameOf,
  onSelect,
}: {
  rows: OverviewRow[];
  money: (amount: string) => string;
  nameOf: (source: OverviewSource) => string;
  onSelect: (source: SelectableSource) => void;
}) {
  const { t, i18n } = useTranslation();
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  const { shown, more } = foldRows(rows);
  const percent = new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 1 });

  return (
    <ul className="divide-y rounded-xl border">
      {shown.map((row) => (
        <li key={row.key}>
          <Row row={row} money={money} name={nameOf(row.source)} percent={percent} onSelect={onSelect} />
        </li>
      ))}
      {more && (
        <li>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={listId}
            className="flex w-full min-w-0 items-start gap-3 px-4 py-3 text-left hover:bg-muted/50"
            onClick={() => setExpanded((current) => !current)}
          >
            {/* The chevron where the others have their icon, so the bars and shares stay in line. */}
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-4">
              <ChevronDownIcon className={cn('transition-transform', expanded && 'rotate-180')} />
            </span>
            <RowBody
              name={t('overview.more')}
              amount={money(more.total)}
              share={more.share}
              color={NEUTRAL_COLOR}
              percent={percent}
            />
          </button>
          {expanded && (
            <ul id={listId} className="divide-y border-t">
              {more.rows.map((row) => (
                <li key={row.key}>
                  <Row row={row} money={money} name={nameOf(row.source)} percent={percent} onSelect={onSelect} />
                </li>
              ))}
            </ul>
          )}
        </li>
      )}
    </ul>
  );
}

function Row({
  row,
  money,
  name,
  percent,
  onSelect,
}: {
  row: OverviewRow;
  money: (amount: string) => string;
  name: string;
  percent: Intl.NumberFormat;
  onSelect: (source: SelectableSource) => void;
}) {
  const { t } = useTranslation();
  const { source } = row;
  const icon =
    source.kind === 'category' ? (
      <AppearanceIcon icon={source.category.icon} color={source.category.color} />
    ) : source.kind === 'debt' ? (
      <AppearanceIcon icon={source.account.icon} color={source.account.color} fallbackIcon="wallet" />
    ) : (
      <AppearanceIcon placeholder="none" />
    );
  const body = (
    <>
      {icon}
      <RowBody
        name={name}
        note={source.kind === 'debt' ? t('overview.debt') : undefined}
        amount={money(row.total)}
        share={row.share}
        color={sourceColor(source)}
        percent={percent}
      />
    </>
  );
  const layout = 'flex w-full min-w-0 items-start gap-3 px-4 py-3 text-left';

  // Money with no category has no filter to lead to.
  return source.kind === 'none' ? (
    <div className={layout}>{body}</div>
  ) : (
    <button type="button" className={cn(layout, 'hover:bg-muted/50')} onClick={() => onSelect(source)}>
      {body}
    </button>
  );
}

function RowBody({
  name,
  note,
  amount,
  share,
  color,
  percent,
}: {
  name: string;
  note?: string;
  amount: string;
  share: number;
  color: string;
  percent: Intl.NumberFormat;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <div className="flex items-baseline gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{name}</p>
          {note && <p className="truncate text-sm text-muted-foreground">{note}</p>}
        </div>
        <p className="font-medium whitespace-nowrap tabular-nums">{amount}</p>
      </div>
      <div className="flex items-center gap-3">
        <div aria-hidden className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full" style={{ width: `${Math.min(100, share * 100)}%`, backgroundColor: color }} />
        </div>
        <p className="w-12 text-right text-sm whitespace-nowrap text-muted-foreground tabular-nums">{percent.format(share)}</p>
      </div>
    </div>
  );
}
