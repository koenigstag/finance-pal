import { ArrowLeftIcon, CalendarDaysIcon, EllipsisIcon, InfinityIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { MonthCalendar } from '@/components/month-calendar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { todayInput } from '@/lib/dates';
import { cn } from '@/lib/utils';
import {
  ALL_TIME,
  dayPeriod,
  formatPeriod,
  monthPeriod,
  periodAnchor,
  rangePeriod,
  weekPeriod,
  yearPeriod,
  type Period,
  type PeriodKind,
} from './period';

// How many days each kind of period is, near enough, as a calendar page would show it.
const GLYPH_DAYS: Partial<Record<PeriodKind, string>> = { day: '1', week: '7', month: '31', year: '365' };

/** The mark for a kind of period: its days on a little calendar page, or a sign for the other two. */
export function PeriodGlyph({ kind, className }: { kind: PeriodKind; className?: string }) {
  const days = GLYPH_DAYS[kind];
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md border-[1.5px] border-current px-1 text-[0.7rem] leading-none font-semibold tabular-nums [&_svg]:size-3.5',
        className,
      )}
    >
      {days ?? (kind === 'all' ? <InfinityIcon /> : <EllipsisIcon />)}
    </span>
  );
}

type View = 'menu' | 'day' | 'range';

interface PeriodSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The period the list is on now.
  period: Period;
  // 0 = Sunday … 6 = Saturday, as the profile keeps it.
  weekStartsOn: number;
  onChange: (period: Period) => void;
}

/**
 * The period menu, from the period's name between the arrows on the transactions page: all time, a
 * day, a week, a month or a year, or any run of days picked on a calendar. The week, month and year
 * on offer are the ones going on now — or, looking back, the ones the period on screen starts in —
 * and each says which it is before it's chosen. Choosing one closes the menu; the day and the range
 * open a calendar first.
 */
export function PeriodSheet({ open, onOpenChange, period, weekStartsOn, onChange }: PeriodSheetProps) {
  const { t, i18n } = useTranslation();
  const [view, setView] = useState<View>('menu');
  // The range being picked: a first tap sets where it starts, the next where it ends.
  const [range, setRange] = useState({ from: '', to: '', picking: 'from' as 'from' | 'to' });

  // Every opening starts from the menu, not wherever the last visit left off.
  useEffect(() => {
    if (open) {
      setView('menu');
    }
  }, [open]);

  const today = todayInput();
  const anchor = periodAnchor(period, today);
  const label = (of: Period) => formatPeriod(of, i18n.language, t('period.allTime'));
  const choose = (next: Period) => {
    onChange(next);
    onOpenChange(false);
  };
  const openRange = () => {
    setRange(period.kind === 'all' ? { from: today, to: today, picking: 'from' } : { from: period.from, to: period.to, picking: 'from' });
    setView('range');
  };
  const pickRangeDay = (day: string) =>
    setRange((current) =>
      current.picking === 'from'
        ? { from: day, to: day, picking: 'to' }
        : { from: day < current.from ? day : current.from, to: day < current.from ? current.from : day, picking: 'from' },
    );
  const calendarLabels = {
    previousMonth: t('transactions.dateSheet.previousMonth'),
    nextMonth: t('transactions.dateSheet.nextMonth'),
  };
  const isToday = period.kind === 'day' && period.from === today;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90svh] flex-col" aria-describedby={undefined}>
        <DialogHeader>
          {view !== 'menu' && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="absolute top-2 left-2"
              aria-label={t('common.back')}
              onClick={() => setView('menu')}
            >
              <ArrowLeftIcon />
            </Button>
          )}
          <DialogTitle className="text-center">
            {view === 'day'
              ? t('period.chooseDay')
              : view === 'range'
                ? t('period.chooseRange')
                : t('period.title')}
          </DialogTitle>
        </DialogHeader>

        {view === 'menu' && (
          <div className="grid grid-cols-2 gap-1.5">
            <Tile
              className="col-span-2"
              glyph={<PeriodGlyph kind="range" className="h-7 min-w-7" />}
              title={t('period.chooseRange')}
              hint={label(period)}
              current={period.kind === 'range'}
              onClick={openRange}
            />
            <Tile
              glyph={<PeriodGlyph kind="all" className="h-7 min-w-7" />}
              title={t('period.allTime')}
              current={period.kind === 'all'}
              onClick={() => choose(ALL_TIME)}
            />
            <Tile
              glyph={<CalendarDaysIcon className="size-7" />}
              title={t('period.chooseDay')}
              current={period.kind === 'day' && !isToday}
              onClick={() => setView('day')}
            />
            <Tile
              glyph={<PeriodGlyph kind="week" className="h-7 min-w-7" />}
              title={t('period.week')}
              hint={label(weekPeriod(anchor, weekStartsOn))}
              current={period.kind === 'week'}
              onClick={() => choose(weekPeriod(anchor, weekStartsOn))}
            />
            <Tile
              glyph={<PeriodGlyph kind="day" className="h-7 min-w-7" />}
              title={t('period.today')}
              hint={label(dayPeriod(today))}
              current={isToday}
              onClick={() => choose(dayPeriod(today))}
            />
            <Tile
              glyph={<PeriodGlyph kind="year" className="h-7 min-w-7" />}
              title={t('period.year')}
              hint={label(yearPeriod(anchor))}
              current={period.kind === 'year'}
              onClick={() => choose(yearPeriod(anchor))}
            />
            <Tile
              glyph={<PeriodGlyph kind="month" className="h-7 min-w-7" />}
              title={t('period.month')}
              hint={label(monthPeriod(anchor))}
              current={period.kind === 'month'}
              onClick={() => choose(monthPeriod(anchor))}
            />
          </div>
        )}

        {view === 'day' && (
          <div className="-mx-4 min-h-0 overflow-y-auto px-4">
            <MonthCalendar
              value={period.kind === 'day' ? period.from : anchor}
              onChange={(day) => choose(dayPeriod(day))}
              weekStartsOn={weekStartsOn}
              locale={i18n.language}
              labels={calendarLabels}
            />
          </div>
        )}

        {view === 'range' && (
          <>
            <div className="-mx-4 flex min-h-0 flex-col gap-3 overflow-y-auto px-4">
              <MonthCalendar
                value={range.from}
                range={range}
                onChange={pickRangeDay}
                weekStartsOn={weekStartsOn}
                locale={i18n.language}
                labels={calendarLabels}
              />
              <div className="text-center" aria-live="polite">
                <p className="font-medium">{label(rangePeriod(range.from, range.to, weekStartsOn))}</p>
                <p className="text-sm text-muted-foreground">
                  {range.picking === 'to' ? t('period.pickLast') : t('period.pickFirst')}
                </p>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" onClick={() => choose(rangePeriod(range.from, range.to, weekStartsOn))}>
                {t('common.done')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface TileProps {
  glyph: ReactNode;
  title: string;
  // What it would choose, said before it's chosen.
  hint?: string;
  // Whether it's the kind of period on screen now.
  current: boolean;
  onClick: () => void;
  className?: string;
}

function Tile({ glyph, title, hint, current, onClick, className }: TileProps) {
  return (
    <button
      type="button"
      aria-current={current || undefined}
      onClick={onClick}
      className={cn(
        'flex min-h-24 flex-col items-center justify-center gap-1 rounded-xl bg-muted/60 px-3 py-4 text-center transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        current && 'bg-primary/15 hover:bg-primary/20',
        className,
      )}
    >
      <span className="mb-1 flex h-7 items-center justify-center">{glyph}</span>
      <span className="text-base font-medium">{title}</span>
      {hint && <span className="text-sm text-muted-foreground">{hint}</span>}
    </button>
  );
}
