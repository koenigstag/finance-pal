import { sankey, sankeyCenter, sankeyLinkHorizontal, type SankeyLink, type SankeyNode } from 'd3-sankey';
import type { TFunction } from 'i18next';
import { useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { useElementSize } from '@/lib/use-element-size';
import { cn } from '@/lib/utils';
import { TOTAL_ID, type FlowGraph, type FlowNode } from './flow-model';
import { sourceColor, type OverviewSource } from './overview-model';
import type { SelectableSource } from './period-overview';

const NODE_WIDTH = 12;
// Room above the plot for the middle column's name and amount, over its bar.
const TOP = 40;
// A name over its amount: two lines, and the height a label needs to itself before the next one.
const LABEL_HEIGHT = 32;
// Between a bar and its label.
const LABEL_GAP = 6;
const CENTER_LABEL_WIDTH = 160;
// The space between the bars of a column: at most this, less when there are many of them, so the
// gaps never take more than a share of the height away from the money.
const MAX_NODE_PADDING = 16;
const MIN_NODE_PADDING = 4;
const MAX_PADDING_SHARE = 0.4;
// A bar thinner than a finger still answers one this tall.
const MIN_HIT_HEIGHT = 24;
const HIT_REACH = 24;
// The flows are pale, so the labels that sit over them stay readable.
const LINK_OPACITY = 0.35;
// What isn't picked, while something is.
const DIMMED = 0.2;

type NodeData = { id: string; node: FlowNode };
type LinkData = { amount: string };
export type LaidNode = SankeyNode<NodeData, LinkData>;
type LaidLink = SankeyLink<NodeData, LinkData>;

interface FlowChartProps {
  graph: FlowGraph;
  money: (amount: string) => string;
  label: string;
  // A category's or a debt's flow leads to the transactions behind it.
  onSelect: (source: SelectableSource) => void;
}

/**
 * The month's money as a Sankey chart: income on the left flowing into what it comes to, and on out
 * to the expenses on the right. Pointing at a flow (or tapping it, on a touch screen) brings it
 * forward and reads it out under the chart, with the way to its transactions.
 */
export function FlowChart({ graph, money, label, onSelect }: FlowChartProps) {
  const { t, i18n } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useElementSize(ref, { width: 320, height: 480 });
  const gradientPrefix = `flow${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  // A mouse points; a finger picks, and picks again to let go.
  const [hovered, setHovered] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const active = hovered ?? picked;
  const pick = (id: string) => setPicked((current) => (current === id ? null : id));
  const point = (event: PointerEvent, id: string) => {
    if (event.pointerType === 'mouse') {
      setHovered(id);
    }
  };

  const layout = useMemo(() => layoutFlow(graph, width, height), [graph, width, height]);
  const hidden = useMemo(() => hiddenLabels(layout.nodes, height), [layout, height]);
  const percent = new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 1 });
  const nameOf = (node: FlowNode) => flowNodeName(node, t);

  // The middle and everything when it's the one picked; otherwise the one picked and its flow.
  const lit = (id: string) => active === null || active === TOTAL_ID || id === active || id === TOTAL_ID;
  const linkLit = (link: LaidLink) => lit(sideOf(link).id);
  const center = layout.nodes.find((node) => node.id === TOTAL_ID);
  const activeNode = graph.nodes.find((node) => node.id === active);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div ref={ref} className="relative min-h-72 flex-1" onPointerLeave={() => setHovered(null)}>
        <svg role="img" aria-label={label} width={width} height={height} className="absolute inset-0 block select-none">
          <defs>
            {layout.links.map((link, index) => (
              <linearGradient
                key={index}
                id={`${gradientPrefix}-${index}`}
                gradientUnits="userSpaceOnUse"
                x1={(link.source as LaidNode).x1}
                x2={(link.target as LaidNode).x0}
              >
                <stop offset="0%" stopColor={(link.source as LaidNode).node.color} stopOpacity={LINK_OPACITY} />
                <stop offset="100%" stopColor={(link.target as LaidNode).node.color} stopOpacity={LINK_OPACITY} />
              </linearGradient>
            ))}
          </defs>

          <g fill="none">
            {layout.links.map((link, index) => (
              <path
                key={index}
                d={linkPath(link) ?? undefined}
                stroke={`url(#${gradientPrefix}-${index})`}
                strokeWidth={Math.max(1, link.width ?? 0)}
                className="cursor-pointer transition-opacity"
                opacity={linkLit(link) ? 1 : DIMMED}
                onPointerEnter={(event) => point(event, sideOf(link).id)}
                onClick={() => pick(sideOf(link).id)}
              />
            ))}
          </g>

          {layout.nodes.map((node) => (
            <rect
              key={node.id}
              x={node.x0}
              y={node.y0}
              width={NODE_WIDTH}
              height={Math.max(1, (node.y1 ?? 0) - (node.y0 ?? 0))}
              rx={2}
              fill={node.node.color}
              className="transition-opacity"
              opacity={lit(node.id) ? 1 : DIMMED}
            />
          ))}

          {/* Bigger than the bars, which can be a pixel thin: reaching in from the edge, and a finger tall. */}
          {layout.nodes.map((node) => {
            const box = hitBox(node);
            return (
              <rect
                key={node.id}
                {...box}
                fill="transparent"
                className="cursor-pointer"
                onPointerEnter={(event) => point(event, node.id)}
                onClick={() => pick(node.id)}
              />
            );
          })}
        </svg>

        {center && (
          <FlowLabel
            node={center.node}
            name={nameOf(center.node)}
            amount={money(center.node.amount)}
            style={{
              top: 0,
              left: ((center.x0 ?? 0) + (center.x1 ?? 0)) / 2 - CENTER_LABEL_WIDTH / 2,
              width: CENTER_LABEL_WIDTH,
            }}
            className="items-center text-center"
            dimmed={!lit(center.id)}
            onPoint={point}
            onPick={pick}
          />
        )}
        {layout.nodes
          .filter((node) => node.id !== TOTAL_ID)
          .map((node) => {
            const left = node.node.column === 0;
            const middle = center ? (left ? (center.x0 ?? 0) : width - (center.x1 ?? 0)) : width / 2;
            const room = middle - NODE_WIDTH - LABEL_GAP * 2;
            const top = Math.min(
              Math.max(((node.y0 ?? 0) + (node.y1 ?? 0)) / 2 - LABEL_HEIGHT / 2, TOP - LABEL_GAP),
              height - LABEL_HEIGHT,
            );
            return (
              <FlowLabel
                key={node.id}
                node={node.node}
                name={nameOf(node.node)}
                amount={money(node.node.amount)}
                style={{
                  top,
                  maxWidth: Math.max(0, room),
                  ...(left ? { left: (node.x1 ?? 0) + LABEL_GAP } : { right: width - (node.x0 ?? 0) + LABEL_GAP }),
                }}
                className={left ? 'items-start text-left' : 'items-end text-right'}
                // Its label gives way to a larger neighbour's; the flow is still there to pick.
                hidden={hidden.has(node.id) && node.id !== active}
                dimmed={!lit(node.id)}
                onPoint={point}
                onPick={pick}
              />
            );
          })}
      </div>

      <Readout
        node={activeNode}
        name={activeNode ? nameOf(activeNode) : ''}
        money={money}
        percent={percent}
        onSelect={onSelect}
      />
    </div>
  );
}

function FlowLabel({
  node,
  name,
  amount,
  style,
  className,
  hidden,
  dimmed,
  onPoint,
  onPick,
}: {
  node: FlowNode;
  name: string;
  amount: string;
  style: CSSProperties;
  className: string;
  hidden?: boolean;
  dimmed: boolean;
  onPoint: (event: PointerEvent, id: string) => void;
  onPick: (id: string) => void;
}) {
  return (
    <button
      type="button"
      style={style}
      className={cn(
        'absolute flex h-8 min-w-0 flex-col justify-center rounded-sm text-xs leading-4 transition-opacity focus-visible:outline-2 focus-visible:outline-ring',
        className,
        // Still read out and reachable from the keyboard, for what has no room to be drawn.
        hidden && 'sr-only',
        dimmed && 'opacity-30',
      )}
      onPointerEnter={(event) => onPoint(event, node.id)}
      onClick={() => onPick(node.id)}
    >
      <span className="max-w-full truncate font-medium">{name}</span>
      <span className="max-w-full truncate text-muted-foreground tabular-nums">{amount}</span>
    </button>
  );
}

// Under the chart, one height whatever it says, so the chart above doesn't move as it changes.
function Readout({
  node,
  name,
  money,
  percent,
  onSelect,
}: {
  node: FlowNode | undefined;
  name: string;
  money: (amount: string) => string;
  percent: Intl.NumberFormat;
  onSelect: (source: SelectableSource) => void;
}) {
  const { t } = useTranslation();
  if (!node) {
    return (
      <div className="flex h-28 shrink-0 items-center justify-center rounded-xl border border-dashed px-4 text-center text-sm text-muted-foreground">
        {t('overview.flow.hint')}
      </div>
    );
  }
  const shareText =
    node.kind === 'total'
      ? null
      : t(
          (node.kind === 'row' || node.kind === 'more' ? node.side === 'income' : node.kind === 'surplus')
            ? 'overview.flow.shareOfIncome'
            : 'overview.flow.shareOfExpense',
          { percent: percent.format(node.share) },
        );
  const source = node.kind === 'row' && node.row.source.kind !== 'none' ? node.row.source : null;

  return (
    <div aria-live="polite" className="flex h-28 shrink-0 flex-col gap-2 overflow-y-auto rounded-xl border px-4 py-3 text-sm">
      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: node.color }} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{name}</p>
          {(source?.kind === 'debt' || shareText) && (
            <p className="truncate text-muted-foreground">
              {[source?.kind === 'debt' ? t('overview.debt') : null, shareText].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        <p className="font-medium whitespace-nowrap tabular-nums">{money(node.amount)}</p>
      </div>
      {source && (
        <Button variant="outline" size="sm" className="self-start" onClick={() => onSelect(source)}>
          {t('overview.flow.transactions')}
        </Button>
      )}
      {node.kind === 'more' && (
        <ul className="flex flex-col gap-1">
          {node.rows.map((row) => (
            <li key={row.key} className="flex items-center gap-2">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: sourceColor(row.source) }} />
              <span className="min-w-0 flex-1 truncate">{sourceName(row.source, t)}</span>
              <span className="whitespace-nowrap tabular-nums">{money(row.total)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Where everything goes at this size: d3-sankey's columns and bar heights, the order of each column
 * kept as the graph gives it (largest first) rather than shuffled to shorten the flows.
 */
export function layoutFlow(graph: FlowGraph, width: number, height: number): { nodes: LaidNode[]; links: LaidLink[] } {
  if (graph.nodes.length === 0) {
    return { nodes: [], links: [] };
  }
  const tallest = Math.max(...[0, 2].map((column) => graph.nodes.filter((node) => node.column === column).length));
  const plot = height - TOP;
  const padding = Math.max(
    MIN_NODE_PADDING,
    Math.min(MAX_NODE_PADDING, Math.floor((plot * MAX_PADDING_SHARE) / Math.max(tallest - 1, 1))),
  );
  const generator = sankey<NodeData, LinkData>()
    .nodeId((node) => node.id)
    // Every source one column before what it feeds, so the surplus ends beside the expenses.
    .nodeAlign(sankeyCenter)
    .nodeWidth(NODE_WIDTH)
    .nodePadding(padding)
    .nodeSort(null)
    .linkSort(null)
    .extent([
      [0, TOP],
      [Math.max(width, NODE_WIDTH * 3), Math.max(height, TOP + 1)],
    ]);
  return generator({
    nodes: graph.nodes.map((node) => ({ id: node.id, node })),
    links: graph.links.map((link) => ({ source: link.source, target: link.target, value: Number(link.amount), amount: link.amount })),
  });
}

/**
 * The side labels that give way, so that none covers another: within a column the larger ones
 * claim their room first, and a smaller one too close to a label already placed goes unlabeled.
 * The middle column's label sits above it and competes with nothing.
 */
export function hiddenLabels(nodes: LaidNode[], height: number): Set<string> {
  const hidden = new Set<string>();
  const placed = new Map<number, number[]>();
  const middle = (node: LaidNode) =>
    Math.min(Math.max(((node.y0 ?? 0) + (node.y1 ?? 0)) / 2, TOP - LABEL_GAP + LABEL_HEIGHT / 2), height - LABEL_HEIGHT / 2);
  [...nodes]
    .filter((node) => node.node.column !== 1)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || middle(a) - middle(b))
    .forEach((node) => {
      const taken = placed.get(node.node.column) ?? [];
      if (taken.every((y) => Math.abs(y - middle(node)) >= LABEL_HEIGHT)) {
        placed.set(node.node.column, [...taken, middle(node)]);
      } else {
        hidden.add(node.id);
      }
    });
  return hidden;
}

/** What a node is called on the chart. */
export function flowNodeName(node: FlowNode, t: TFunction): string {
  switch (node.kind) {
    case 'row':
      return sourceName(node.row.source, t);
    case 'more':
      return t('overview.more');
    case 'total':
      return t('overview.flow.total');
    case 'surplus':
      return t('overview.flow.surplus');
    case 'deficit':
      return t('overview.flow.deficit');
  }
}

function sourceName(source: OverviewSource, t: TFunction): string {
  return source.kind === 'category' ? source.category.name : source.kind === 'debt' ? source.account.name : t('overview.noCategory');
}

// The flow's end that isn't the middle: every flow runs between one side's node and the middle.
function sideOf(link: LaidLink): LaidNode {
  const source = link.source as LaidNode;
  return source.id === TOTAL_ID ? (link.target as LaidNode) : source;
}

const linkPath = sankeyLinkHorizontal<NodeData, LinkData>();

function hitBox(node: LaidNode): { x: number; y: number; width: number; height: number } {
  const y0 = node.y0 ?? 0;
  const y1 = node.y1 ?? 0;
  const height = Math.max(MIN_HIT_HEIGHT, y1 - y0);
  const y = (y0 + y1) / 2 - height / 2;
  const x0 = node.x0 ?? 0;
  if (node.node.column === 0) {
    return { x: x0, y, width: NODE_WIDTH + HIT_REACH, height };
  }
  if (node.node.column === 2) {
    return { x: x0 - HIT_REACH, y, width: NODE_WIDTH + HIT_REACH, height };
  }
  return { x: x0 - HIT_REACH / 2, y, width: NODE_WIDTH + HIT_REACH, height };
}

