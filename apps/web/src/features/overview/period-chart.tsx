import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { capitalizeFirst } from '@/lib/text';
import { useElementSize } from '@/lib/use-element-size';
import { useAmountsHidden } from '@/lib/use-money';
import { cn } from '@/lib/utils';
import type { OverviewColumn, OverviewUnit } from './overview-model';

// The plot's height, the room above it for the top gridline's label, and below it for the days.
const PLOT_HEIGHT = 160;
const PLOT_TOP = 8;
const AXIS_HEIGHT = 20;
// All of it, which the pie beside it in the overview matches, so switching between the two moves
// nothing under them.
export const CHART_HEIGHT = PLOT_TOP + PLOT_HEIGHT + AXIS_HEIGHT;
// Bars stay thin however wide the window: what the slot has left over is air.
const MAX_BAR_WIDTH = 24;
// Rounded where the data ends, square on the baseline.
const BAR_RADIUS = 2;
// A day with very little still shows as something next to one with a lot.
const MIN_BAR_HEIGHT = 2;
// With this many columns or fewer, each gets a label if it fits.
const LABEL_ALL_UP_TO = 12;
// Beyond that, the days of the month a label goes under; the rest are read off their neighbours.
const LABELED_DAYS = [1, 5, 10, 15, 20, 25, 30];
// And the months: the start of each quarter.
const LABELED_MONTHS = [0, 3, 6, 9];
// Roughly how wide a label is at the axis' font size, per character and in all.
const LABEL_CHAR_WIDTH = 6.5;
const LABEL_PADDING = 6;
// How many of a day's parts its readout lists before folding the rest into a count.
const READOUT_PARTS = 5;
const READOUT_WIDTH = 232;

interface PeriodChartProps {
  columns: OverviewColumn[];
  // What each column stands for: a day, a month or a year.
  unit: OverviewUnit;
  // The column today falls in, when the period has it.
  today: number | null;
  colorOf: (key: string) => string;
  nameOf: (key: string) => string;
  money: (amount: string) => string;
  label: string;
}

/**
 * A period's money a column per day — or per month, or per year, for a long one — each split into
 * what it went on, in their colors. Pointing at a column (or tapping it, on a touch screen) reads
 * out what it was. The rows under the chart carry the same money in words, so nothing here depends
 * on telling colors apart.
 */
export function PeriodChart({ columns, unit, today, colorOf, nameOf, money, label }: PeriodChartProps) {
  const { i18n } = useTranslation();
  const amountsHidden = useAmountsHidden();
  const ref = useRef<HTMLDivElement>(null);
  // A guess until it's measured, and in tests, which lay nothing out.
  const { width } = useElementSize(ref, { width: 320, height: CHART_HEIGHT });
  // An id SVG's url(#…) can name as it is.
  const clipPrefix = `bars${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  // A mouse points; a finger picks, and picks again to let go.
  const [hovered, setHovered] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const active = hovered ?? picked;

  const compact = new Intl.NumberFormat(i18n.language, { notation: 'compact', maximumFractionDigits: 1 });
  const ticks = niceTicks(Math.max(0, ...columns.map((column) => Number(column.total))));
  const top = ticks[ticks.length - 1];
  // With amounts hidden the gridlines stay, unlabelled: the bars still show the shape, not the sums.
  const tickLabels = ticks.map((tick) => (amountsHidden && tick !== 0 ? '' : compact.format(tick)));
  // Wide enough for the longest label at the axis' font size.
  const gutter = Math.max(24, Math.max(...tickLabels.map((text) => text.length)) * 6 + 8);
  const slot = (width - gutter) / Math.max(1, columns.length);
  const barWidth = Math.min(MAX_BAR_WIDTH, Math.max(2, slot * 0.7));
  const baseline = PLOT_TOP + PLOT_HEIGHT;
  const scale = (value: number) => (value / top) * PLOT_HEIGHT;
  const center = (index: number) => gutter + slot * (index - 0.5);
  const labels = axisLabels(columns, unit, today, center, i18n.language);

  const activeColumn = active === null ? undefined : columns[active - 1];
  const readoutLeft =
    activeColumn === undefined
      ? 0
      : // Beside the column rather than over it, on whichever side has the room.
        center(activeColumn.index) > width / 2
        ? Math.max(0, center(activeColumn.index) - barWidth / 2 - 8 - READOUT_WIDTH)
        : Math.max(0, Math.min(width - READOUT_WIDTH, center(activeColumn.index) + barWidth / 2 + 8));

  return (
    <div ref={ref} className="relative" onPointerLeave={() => setHovered(null)}>
      <svg role="img" aria-label={label} width={width} height={CHART_HEIGHT} className="block overflow-visible select-none">
        {ticks.map((tick, index) => {
          const y = Math.round(baseline - scale(tick)) + 0.5;
          return (
            <g key={tick}>
              <line x1={gutter} x2={width} y1={y} y2={y} className="stroke-border" strokeWidth={1} />
              <text x={gutter - 6} y={y} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
                {tickLabels[index]}
              </text>
            </g>
          );
        })}

        {columns.map((column) => {
          const raw = scale(Number(column.total));
          if (raw <= 0) {
            return null;
          }
          const height = Math.max(MIN_BAR_HEIGHT, raw);
          const stretch = height / raw;
          const x = center(column.index) - barWidth / 2;
          const clipId = `${clipPrefix}-${column.index}`;
          let bottom = baseline;
          return (
            <g key={column.index} className={cn('transition-opacity', active !== null && active !== column.index && 'opacity-35')}>
              <defs>
                {/* Reaching past the baseline, so only the top corners come out round. */}
                <clipPath id={clipId}>
                  <rect x={x} y={baseline - height} width={barWidth} height={height + BAR_RADIUS} rx={BAR_RADIUS} />
                </clipPath>
              </defs>
              <g clipPath={`url(#${clipId})`}>
                {column.parts.map((part, index) => {
                  const partHeight = scale(Number(part.amount)) * stretch;
                  const y = bottom - partHeight;
                  bottom = y;
                  // A hairline of the page between one part and the one under it, so neighbours
                  // of the same color still read as two.
                  const gap = index > 0 && partHeight > 1.5 ? 1 : 0;
                  return (
                    <rect key={part.key} x={x} y={y} width={barWidth} height={partHeight - gap} fill={colorOf(part.key)} />
                  );
                })}
              </g>
            </g>
          );
        })}

        {labels.map(({ index, text }) => (
          <text
            key={index}
            x={center(index)}
            y={baseline + AXIS_HEIGHT - 4}
            textAnchor="middle"
            className={cn('text-[11px] tabular-nums', index === today ? 'fill-foreground font-semibold' : 'fill-muted-foreground')}
          >
            {text}
          </text>
        ))}

        {/* Hit areas a whole slot wide and the plot's height, bigger than any bar. */}
        {columns.map((column) => (
          <rect
            key={column.index}
            x={gutter + slot * (column.index - 1)}
            y={PLOT_TOP}
            width={slot}
            height={PLOT_HEIGHT}
            fill="transparent"
            onPointerEnter={(event) => event.pointerType === 'mouse' && setHovered(column.index)}
            onClick={() => setPicked((current) => (current === column.index ? null : column.index))}
          />
        ))}
      </svg>

      {activeColumn && (
        <div
          className="pointer-events-none absolute top-0 flex flex-col gap-1 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
          style={{ left: readoutLeft, width: Math.min(READOUT_WIDTH, width) }}
        >
          <p className="text-muted-foreground">{columnName(activeColumn, unit, i18n.language)}</p>
          <p className="font-medium tabular-nums">{money(activeColumn.total)}</p>
          {activeColumn.parts.slice(0, READOUT_PARTS).map((part) => (
            <div key={part.key} className="flex items-center gap-2">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colorOf(part.key) }} />
              <span className="min-w-0 flex-1 truncate">{nameOf(part.key)}</span>
              <span className="whitespace-nowrap tabular-nums">{money(part.amount)}</span>
            </div>
          ))}
          {activeColumn.parts.length > READOUT_PARTS && <DayMore count={activeColumn.parts.length - READOUT_PARTS} />}
        </div>
      )}
    </div>
  );
}

// A column's first day, as a Date at local midnight.
function startOf(column: OverviewColumn): Date {
  const [year, month, day] = column.start.split('-').map(Number);
  return new Date(year, month - 1, day);
}

// What a column is, in full, above its readout: "Thu, 3 December", "December 2026", "2026".
function columnName(column: OverviewColumn, unit: OverviewUnit, locale: string): string {
  const start = startOf(column);
  if (unit === 'year') {
    return String(start.getFullYear());
  }
  if (unit === 'month') {
    return capitalizeFirst(new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(start), locale);
  }
  const otherYear = start.getFullYear() !== new Date().getFullYear();
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    ...(otherYear ? ({ year: 'numeric' } as const) : {}),
  }).format(start);
}

/**
 * The labels under the columns: the day of the month, the month (January by its year, when the
 * columns run across more than one), or the year. Every column gets one while there are few; past
 * that, only some do — the 1st, 5th, 10th… of a month, the start of each quarter — and today's
 * wherever it falls. Any that would run into one already placed give way, today's going first.
 */
export function axisLabels(
  columns: OverviewColumn[],
  unit: OverviewUnit,
  today: number | null,
  center: (index: number) => number,
  locale: string,
): { index: number; text: string }[] {
  const shortMonth = new Intl.DateTimeFormat(locale, { month: 'short' });
  const years = new Set(columns.map((column) => column.start.slice(0, 4)));
  const textOf = (column: OverviewColumn) => {
    const start = startOf(column);
    if (unit === 'day') {
      return String(start.getDate());
    }
    if (unit === 'year' || (years.size > 1 && start.getMonth() === 0)) {
      return String(start.getFullYear());
    }
    return shortMonth.format(start);
  };
  const regular = (column: OverviewColumn) => {
    if (columns.length <= LABEL_ALL_UP_TO || unit === 'year') {
      return true;
    }
    const start = startOf(column);
    return unit === 'day' ? LABELED_DAYS.includes(start.getDate()) : LABELED_MONTHS.includes(start.getMonth());
  };

  const placed: { index: number; text: string; left: number; right: number }[] = [];
  const place = (column: OverviewColumn) => {
    const text = textOf(column);
    const half = (text.length * LABEL_CHAR_WIDTH + LABEL_PADDING) / 2;
    const left = center(column.index) - half;
    const right = center(column.index) + half;
    if (placed.every((other) => right <= other.left || left >= other.right)) {
      placed.push({ index: column.index, text, left, right });
    }
  };
  const todayColumn = today === null ? undefined : columns[today - 1];
  if (todayColumn) {
    place(todayColumn);
  }
  for (const column of columns) {
    if (column !== todayColumn && regular(column)) {
      place(column);
    }
  }
  return placed.sort((a, b) => a.index - b.index).map(({ index, text }) => ({ index, text }));
}

function DayMore({ count }: { count: number }) {
  const { t } = useTranslation();
  return <p className="text-muted-foreground">{t('overview.dayMore', { count })}</p>;
}

/**
 * Round steps from zero up past `max`: three or four gridlines at 1, 2, 2.5 or 5 times a power of
 * ten. A period with nothing still gets an axis.
 */
export function niceTicks(max: number): number[] {
  if (max <= 0) {
    return [0, 1];
  }
  const rough = max / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * power >= rough) ?? 10) * power;
  const ticks = [0];
  while (ticks[ticks.length - 1] < max) {
    ticks.push(ticks.length * step);
  }
  return ticks;
}
