import { describe, expect, it } from 'vitest';
import type { Account } from '@/features/accounts/queries';
import type { Category } from '@/features/categories/queries';
import { MONEY_HEX } from '@/lib/money-colors';
import { buildFlow, TOTAL_ID, type FlowGraph } from './flow-model';
import { monthPeriod } from '@/features/period/period';
import { buildOverview, NEUTRAL_COLOR } from './overview-model';
import type { OverviewDays } from './queries';

const groupId = '11111111-1111-4111-8111-111111111111';
const UAH = 1;

const category = (id: string, type: Category['type'], color: string | null = null): Category => ({
  id,
  currencyId: null,
  groupId,
  parentId: null,
  type,
  name: id,
  icon: null,
  color,
  sortOrder: 0,
  archived: false,
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});
const loan = {
  id: 'loan',
  groupId,
  type: 'debt',
  name: 'Loan',
  currencyId: UAH,
  isFavourite: false,
  icon: null,
  color: null,
  description: null,
  isIncludedInBalance: true,
  notificationBank: null,
  notificationCard: null,
  sortOrder: 0,
  archived: false,
  archivedAt: null,
  balance: '0.00',
  plannedBalance: '0.00',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} satisfies Account;

const expenseNames = ['groceries', 'cafe', 'transport', 'home', 'health', 'gifts', 'clothes', 'pets', 'books'];
const categories = [
  ...expenseNames.map((name) => category(name, 'expense', name === 'groceries' ? '#22aa55' : null)),
  category('salary', 'income'),
  category('bonus', 'income'),
];

const entry = (amount: string, target: Partial<OverviewDays[number]> = {}): OverviewDays[number] => ({
  day: '2026-10-05',
  type: 'expense',
  categoryId: null,
  accountId: null,
  currencyId: UAH,
  amount,
  ...target,
});

const flowOf = (days: OverviewDays, limit?: number): FlowGraph =>
  buildFlow(
    buildOverview({
      days,
      period: monthPeriod('2026-10-01'),
      now: new Date(2026, 9, 12, 15),
      categories,
      accounts: [loan],
      mainCurrencyId: UAH,
      rate: () => null,
    }),
    limit,
  );

// What flows into a node and out of it: the two sides of the middle have to match.
const through = (graph: FlowGraph, id: string) => ({
  in: graph.links.filter((link) => link.target === id).reduce((sum, link) => sum + Number(link.amount), 0),
  out: graph.links.filter((link) => link.source === id).reduce((sum, link) => sum + Number(link.amount), 0),
});

describe('buildFlow', () => {
  it('runs the income through the month to the expenses, and on to what was left over', () => {
    const graph = flowOf([
      entry('9000.00', { type: 'income', categoryId: 'salary' }),
      entry('500.00', { categoryId: 'groceries' }),
      entry('100.00', { categoryId: 'cafe' }),
      entry('30.00'),
    ]);

    expect(graph.nodes.map((node) => [node.id, node.column, node.amount])).toEqual([
      ['income:category:salary', 0, '9000.00'],
      [TOTAL_ID, 1, '9000.00'],
      ['expense:category:groceries', 2, '500.00'],
      ['expense:category:cafe', 2, '100.00'],
      ['expense:none', 2, '30.00'],
      ['surplus', 2, '8370.00'],
    ]);
    expect(graph.links).toContainEqual({ source: 'income:category:salary', target: TOTAL_ID, amount: '9000.00' });
    expect(graph.links).toContainEqual({ source: TOTAL_ID, target: 'surplus', amount: '8370.00' });
    expect(through(graph, TOTAL_ID)).toEqual({ in: 9000, out: 9000 });
    expect(graph).toMatchObject({ income: '9000.00', expense: '630.00', net: '8370.00' });
  });

  it('draws what was spent beyond the income flowing in beside it', () => {
    const graph = flowOf([entry('500.00', { type: 'income', categoryId: 'salary' }), entry('1230.00', { categoryId: 'groceries' })]);

    const deficit = graph.nodes.find((node) => node.id === 'deficit');
    expect(deficit).toMatchObject({ column: 0, amount: '730.00', color: MONEY_HEX.negative });
    // 730 of the 1 230 spent wasn't covered.
    expect(deficit?.share).toBeCloseTo(730 / 1230);
    expect(graph.nodes.find((node) => node.id === TOTAL_ID)?.amount).toBe('1230.00');
    expect(graph.nodes.some((node) => node.id === 'surplus')).toBe(false);
    expect(through(graph, TOTAL_ID)).toEqual({ in: 1230, out: 1230 });
    expect(graph.net).toBe('-730.00');
  });

  it('balances without a surplus or a deficit when the month came out even', () => {
    const graph = flowOf([entry('500.00', { type: 'income', categoryId: 'salary' }), entry('500.00', { categoryId: 'groceries' })]);

    expect(graph.nodes.map((node) => node.id)).toEqual(['income:category:salary', TOTAL_ID, 'expense:category:groceries']);
  });

  it('folds the smaller ones of a side into one, past the limit', () => {
    const graph = flowOf(
      expenseNames.map((name, index) => entry(`${(expenseNames.length - index) * 100}.00`, { categoryId: name })),
      5,
    );

    const right = graph.nodes.filter((node) => node.column === 2);
    expect(right.map((node) => node.id)).toEqual([
      'expense:category:groceries',
      'expense:category:cafe',
      'expense:category:transport',
      'expense:category:home',
      'expense:more',
    ]);
    const more = right[4];
    expect(more).toMatchObject({ kind: 'more', amount: '1500.00', color: NEUTRAL_COLOR });
    expect(more.kind === 'more' && more.rows.map((row) => row.key)).toEqual([
      'category:health',
      'category:gifts',
      'category:clothes',
      'category:pets',
      'category:books',
    ]);
    // Nothing came in, so all of it was spent beyond the income.
    expect(graph.nodes.find((node) => node.id === 'deficit')?.amount).toBe('4500.00');
  });

  it("keeps a debt on each side apart: what was borrowed in, what was paid off out", () => {
    const graph = flowOf([
      entry('2000.00', { type: 'income', accountId: 'loan' }),
      entry('800.00', { accountId: 'loan' }),
      entry('100.00', { categoryId: 'groceries' }),
    ]);

    expect(graph.nodes.map((node) => node.id)).toContain('income:debt:loan');
    expect(graph.nodes.map((node) => node.id)).toContain('expense:debt:loan');
    expect(graph.nodes.find((node) => node.id === 'expense:category:groceries')?.color).toBe('#22aa55');
  });

  it('has nothing to draw for a month with nothing in it', () => {
    expect(flowOf([])).toEqual({ nodes: [], links: [], income: '0.00', expense: '0.00', net: '0.00' });
  });
});
