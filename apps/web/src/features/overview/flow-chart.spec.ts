import { describe, expect, it } from 'vitest';
import { hiddenLabels, layoutFlow } from './flow-chart';
import { TOTAL_ID, type FlowGraph, type FlowNode } from './flow-model';
import type { OverviewRow } from './overview-model';

const row = (key: string, total: string): OverviewRow => ({ key, source: { kind: 'none' }, total, share: 0 });

const side = (id: string, column: 0 | 2, amount: string): FlowNode => ({
  id,
  column,
  kind: 'row',
  side: column === 0 ? 'income' : 'expense',
  row: row(id, amount),
  amount,
  share: 0,
  color: '#000000',
});

// One income, one large expense and a run of small ones under it.
const graph: FlowGraph = {
  nodes: [
    side('salary', 0, '1000.00'),
    { id: TOTAL_ID, column: 1, kind: 'total', amount: '1000.00', share: 1, color: '#000000' },
    side('rent', 2, '900.00'),
    side('tea', 2, '40.00'),
    side('bus', 2, '30.00'),
    side('stamps', 2, '30.00'),
  ],
  links: [
    { source: 'salary', target: TOTAL_ID, amount: '1000.00' },
    { source: TOTAL_ID, target: 'rent', amount: '900.00' },
    { source: TOTAL_ID, target: 'tea', amount: '40.00' },
    { source: TOTAL_ID, target: 'bus', amount: '30.00' },
    { source: TOTAL_ID, target: 'stamps', amount: '30.00' },
  ],
  income: '1000.00',
  expense: '1000.00',
  net: '0.00',
};

describe('layoutFlow', () => {
  it('puts the income at the left edge, the expenses at the right, and the month between', () => {
    const { nodes } = layoutFlow(graph, 360, 480);
    const at = (id: string) => nodes.find((node) => node.id === id);

    expect(at('salary')?.x0).toBe(0);
    expect(at('rent')?.x1).toBe(360);
    expect(at(TOTAL_ID)?.x0).toBeGreaterThan(100);
    expect(at(TOTAL_ID)?.x1).toBeLessThan(260);
  });

  it('keeps each column in the order given, largest on top', () => {
    const { nodes } = layoutFlow(graph, 360, 480);
    const right = nodes.filter((node) => node.node.column === 2).sort((a, b) => (a.y0 ?? 0) - (b.y0 ?? 0));

    expect(right.map((node) => node.id)).toEqual(['rent', 'tea', 'bus', 'stamps']);
  });

  it('draws nothing for a graph with nothing in it', () => {
    expect(layoutFlow({ ...graph, nodes: [], links: [] }, 360, 480)).toEqual({ nodes: [], links: [] });
  });
});

describe('hiddenLabels', () => {
  it('lets a small label give way to a larger neighbour too close to it, never the other way', () => {
    const { nodes } = layoutFlow(graph, 360, 480);
    const hidden = hiddenLabels(nodes, 480);

    expect(hidden.has('rent')).toBe(false);
    expect(hidden.has('salary')).toBe(false);
    // The slivers under rent sit closer together than a label is tall: the largest of them keeps its
    // name, and the one right under it gives way.
    expect(hidden.has('tea')).toBe(false);
    expect(hidden.has('bus')).toBe(true);
  });

  it('labels everything when there is room for it', () => {
    const roomy: FlowGraph = {
      ...graph,
      nodes: graph.nodes.filter((node) => node.id !== 'bus' && node.id !== 'stamps'),
      links: graph.links.filter((link) => link.target !== 'bus' && link.target !== 'stamps'),
    };
    const { nodes } = layoutFlow(roomy, 360, 480);

    expect(hiddenLabels(nodes, 480).size).toBe(0);
  });
});
