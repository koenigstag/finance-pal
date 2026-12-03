import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { useElementSize } from '@/lib/use-element-size';
import { cn } from '@/lib/utils';
import { sourceColor, type OverviewRow, type OverviewSource } from './overview-model';
import { CHART_HEIGHT } from './period-chart';
import type { SelectableSource } from './period-overview';

// As tall as the columns, so switching between the two moves nothing under them.
const SIZE = CHART_HEIGHT;
// The ring, with room around it for the picked segment to stand out by.
const ACTIVE_GROWTH = 4;
const OUTER_RADIUS = SIZE / 2 - ACTIVE_GROWTH;
const INNER_RADIUS = OUTER_RADIUS - 22;
// The page's color between neighbouring segments, so two of one color still read as two.
const GAP = 2;
const READOUT_WIDTH = 216;
// From the ring's edge to the corner of the readout beside it.
const READOUT_OFFSET = 8;
// How far the readout reaches back past that point, to sit level with the segment rather than off it.
const READOUT_OVERLAP = 16;
const TURN = 2 * Math.PI;

/** A row's slice of the ring, in radians clockwise from twelve o'clock. */
export interface PieSegment {
  row: OverviewRow;
  start: number;
  end: number;
}

interface PieChartProps {
  // Largest first, which is the order the ring goes round in.
  rows: OverviewRow[];
  // What they add up to, in the middle of the ring, under its name.
  total: string;
  totalLabel: string;
  nameOf: (source: OverviewSource) => string;
  money: (amount: string) => string;
  label: string;
  // A category's or a debt's segment leads to the transactions behind it.
  onSelect: (source: SelectableSource) => void;
}

/**
 * A period's money as a ring, a segment per category or debt in its color, with what it all comes
 * to in the middle. Tapping a segment (or clicking it) reads out what it is, with the way to its
 * transactions; pointing at one with a mouse reads it out too. The rows under the chart carry the
 * same money in words, so nothing here depends on telling colors apart.
 */
export function PieChart({ rows, total, totalLabel, nameOf, money, label, onSelect }: PieChartProps) {
  const { t, i18n } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  // A guess until it's measured, and in tests, which lay nothing out.
  const { width } = useElementSize(ref, { width: 320, height: SIZE });
  // A mouse points; a finger picks, and picks again to let go. What's picked holds until then, so a
  // mouse can go over other segments on its way to the readout's button.
  const [hovered, setHovered] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const active = picked ?? hovered;

  // A tap anywhere else, or Escape, lets go of what's picked.
  useEffect(() => {
    if (picked === null) {
      return;
    }
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !ref.current?.contains(event.target)) {
        setPicked(null);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPicked(null);
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [picked]);

  const segments = pieSegments(rows);
  const cx = width / 2;
  const cy = SIZE / 2;
  const activeSegment = segments.find((segment) => segment.row.key === active);
  const totalText = money(total);
  const percent = new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 1 });

  return (
    <div ref={ref} className="relative" style={{ height: SIZE }} onPointerLeave={() => setHovered(null)}>
      <svg
        role="img"
        aria-label={label}
        width={width}
        height={SIZE}
        className="block select-none"
        // The hole and the corners are nothing to pick: a tap there lets go.
        onClick={(event) => event.target === event.currentTarget && setPicked(null)}
      >
        {segments.length === 0 ? (
          <path d={sectorPath(cx, cy, INNER_RADIUS, OUTER_RADIUS, 0, TURN)} className="fill-muted" />
        ) : (
          segments.map((segment) => {
            const key = segment.row.key;
            const grown = key === active;
            return (
              <path
                key={key}
                data-key={key}
                d={sectorPath(cx, cy, INNER_RADIUS, OUTER_RADIUS + (grown ? ACTIVE_GROWTH : 0), segment.start, segment.end)}
                fill={sourceColor(segment.row.source)}
                strokeWidth={GAP}
                strokeLinejoin="round"
                className={cn(
                  'cursor-pointer stroke-background transition-opacity',
                  active !== null && !grown && 'opacity-35',
                )}
                onPointerEnter={(event) => event.pointerType === 'mouse' && setHovered(key)}
                onClick={() => setPicked((current) => (current === key ? null : key))}
              />
            );
          })
        )}
      </svg>

      {/* Over the hole, letting taps through to the ring's own handling of them. */}
      <div
        className="pointer-events-none absolute flex -translate-1/2 flex-col items-center justify-center gap-0.5 text-center"
        style={{ left: cx, top: cy, width: (INNER_RADIUS - 6) * 2 }}
      >
        <span className="max-w-full truncate text-xs text-muted-foreground">{totalLabel}</span>
        <span
          className={cn(
            'font-semibold whitespace-nowrap tabular-nums',
            totalText.length <= 9 ? 'text-lg' : totalText.length <= 12 ? 'text-base' : 'text-sm',
          )}
        >
          {totalText}
        </span>
      </div>

      {activeSegment && (
        <Readout
          segment={activeSegment}
          // Only a picked one's button can be reached: under a pointer it would only be in the way.
          pinned={activeSegment.row.key === picked}
          style={readoutPlacement(activeSegment, width)}
          name={nameOf(activeSegment.row.source)}
          note={activeSegment.row.source.kind === 'debt' ? t('overview.debt') : undefined}
          amount={money(activeSegment.row.total)}
          share={percent.format(activeSegment.row.share)}
          onSelect={onSelect}
        />
      )}
    </div>
  );
}

function Readout({
  segment,
  pinned,
  style,
  name,
  note,
  amount,
  share,
  onSelect,
}: {
  segment: PieSegment;
  pinned: boolean;
  style: CSSProperties;
  name: string;
  note: string | undefined;
  amount: string;
  share: string;
  onSelect: (source: SelectableSource) => void;
}) {
  const { t } = useTranslation();
  const { source } = segment.row;

  return (
    <div
      className={cn(
        'absolute flex flex-col gap-1 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md',
        !pinned && 'pointer-events-none',
      )}
      style={style}
    >
      <div className="flex items-center gap-2">
        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: sourceColor(source) }} />
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
      </div>
      {note && <p className="truncate text-muted-foreground">{note}</p>}
      <p className="whitespace-nowrap tabular-nums">
        <span className="font-medium">{amount}</span>
        <span className="text-muted-foreground"> · {share}</span>
      </p>
      {/* Money with no category has no filter to lead to. */}
      {pinned && source.kind !== 'none' && (
        <Button variant="outline" size="sm" className="mt-1 self-start" onClick={() => onSelect(source)}>
          {t('overview.transactions')}
        </Button>
      )}
    </div>
  );
}

/**
 * Where each row's slice of the ring starts and ends, going round from twelve o'clock in the rows'
 * order. Anything that came to nothing has no slice.
 */
export function pieSegments(rows: OverviewRow[]): PieSegment[] {
  const counted = rows.filter((row) => Number(row.total) > 0);
  const whole = counted.reduce((sum, row) => sum + Number(row.total), 0);
  let start = 0;
  return counted.map((row, index) => {
    // The last one closes the ring, whatever the floating point lost on the way round.
    const end = index === counted.length - 1 ? TURN : start + (Number(row.total) / whole) * TURN;
    const segment = { row, start, end };
    start = end;
    return segment;
  });
}

/** The outline of a slice of a ring centered on (cx, cy): the whole ring when it goes all the way round. */
export function sectorPath(cx: number, cy: number, inner: number, outer: number, start: number, end: number): string {
  const point = (radius: number, angle: number) =>
    `${round(cx + radius * Math.sin(angle))} ${round(cy - radius * Math.cos(angle))}`;
  if (end - start >= TURN - 1e-9) {
    // An arc can't end where it starts, so a whole circle is two halves: the outside one way round
    // and the inside the other, which leaves the hole unfilled.
    return [
      `M ${point(outer, 0)}`,
      `A ${outer} ${outer} 0 1 1 ${point(outer, Math.PI)}`,
      `A ${outer} ${outer} 0 1 1 ${point(outer, 0)} Z`,
      `M ${point(inner, 0)}`,
      `A ${inner} ${inner} 0 1 0 ${point(inner, Math.PI)}`,
      `A ${inner} ${inner} 0 1 0 ${point(inner, 0)} Z`,
    ].join(' ');
  }
  const large = end - start > Math.PI ? 1 : 0;
  return [
    `M ${point(outer, start)}`,
    `A ${outer} ${outer} 0 ${large} 1 ${point(outer, end)}`,
    `L ${point(inner, end)}`,
    `A ${inner} ${inner} 0 ${large} 0 ${point(inner, start)} Z`,
  ].join(' ');
}

/**
 * Where a segment's readout goes in a chart this wide: beside the ring, on the segment's side of it
 * and level with the segment's middle, kept inside the chart. On a phone that leaves it over part of
 * the ring, as there is no room beside it.
 */
export function readoutPlacement(segment: PieSegment, width: number): CSSProperties {
  const middle = (segment.start + segment.end) / 2;
  const reach = OUTER_RADIUS + ACTIVE_GROWTH + READOUT_OFFSET;
  const y = SIZE / 2 - reach * Math.cos(middle);
  const readoutWidth = Math.min(READOUT_WIDTH, width);
  const beside = Math.sin(middle) >= 0 ? width / 2 + reach : width / 2 - reach - readoutWidth;
  const left = Math.min(Math.max(0, beside), width - readoutWidth);
  // Hanging down from a segment in the upper half, standing up from one in the lower.
  const vertical =
    Math.cos(middle) >= 0
      ? { top: Math.max(0, y - READOUT_OVERLAP) }
      : { bottom: Math.max(0, SIZE - y - READOUT_OVERLAP) };
  return { left, width: readoutWidth, ...vertical };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
