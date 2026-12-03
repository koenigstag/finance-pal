import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { formatPeriod, type Period } from './period';
import { PeriodGlyph, PeriodSheet } from './period-sheet';

interface PeriodSwitcherProps {
  // The period the page is on.
  period: Period;
  // The one to name: the period a half-finished drag of the strip is nearest.
  shown: Period;
  // 0 = Sunday … 6 = Saturday, as the profile keeps it.
  weekStartsOn: number;
  onStep: (delta: -1 | 1) => void;
  onChange: (period: Period) => void;
}

/**
 * The period's name between arrows to the one before and the one after. The name itself opens the
 * menu of periods to switch to (see PeriodSheet), and changes with what is chosen there.
 */
export function PeriodSwitcher({ period, shown, weekStartsOn, onStep, onChange }: PeriodSwitcherProps) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const label = formatPeriod(shown, i18n.language, t('period.allTime'));
  // All time has nothing either side of it.
  const allTime = period.kind === 'all';

  return (
    <div className="flex items-center justify-between gap-1 md:justify-start">
      <Button variant="ghost" size="icon" aria-label={t('period.previous')} disabled={allTime} onClick={() => onStep(-1)}>
        <ChevronLeftIcon />
      </Button>
      <Button
        variant="secondary"
        aria-haspopup="dialog"
        aria-label={t('period.open', { period: label })}
        onClick={() => setOpen(true)}
        className="h-10 min-w-0 flex-1 gap-2 rounded-full px-4 md:h-9 md:min-w-56 md:flex-none"
      >
        <PeriodGlyph kind={shown.kind} />
        <span aria-live="polite" className="truncate">
          {label}
        </span>
        <ChevronDownIcon className="text-muted-foreground" />
      </Button>
      <Button variant="ghost" size="icon" aria-label={t('period.next')} disabled={allTime} onClick={() => onStep(1)}>
        <ChevronRightIcon />
      </Button>
      <PeriodSheet open={open} onOpenChange={setOpen} period={period} weekStartsOn={weekStartsOn} onChange={onChange} />
    </div>
  );
}
