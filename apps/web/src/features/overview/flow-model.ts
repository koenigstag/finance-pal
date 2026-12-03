import { sumMoney } from '@/lib/money';
import { MONEY_HEX } from '@/lib/money-colors';
import { foldRows, NEUTRAL_COLOR, sourceColor, type OverviewRow, type OverviewView } from './overview-model';

// How many categories and debts a side shows before the smaller ones fold into one. Past that, on a
// phone, each is a sliver too thin to name or to tap.
export const FLOW_SIDE_LIMIT = 7;

// The middle column, what the month's money comes to: darker than the folded and uncategorized gray,
// so it doesn't read as one of them.
export const TOTAL_COLOR = '#6f6e75';

/** Which way money goes through a node: in from the left, out to the right. */
export type FlowSide = 'income' | 'expense';

// The three columns, left to right: where money came from, what it comes to, where it went.
export type FlowColumn = 0 | 1 | 2;

interface FlowNodeBase {
  id: string;
  column: FlowColumn;
  // In the main currency.
  amount: string;
  // Of the side's total, from 0 to 1: a category's of the income or the expenses, what was left of
  // the income, or how much of the spending the income didn't cover. 1 for the middle.
  share: number;
  color: string;
}

export type FlowNode = FlowNodeBase &
  (
    | { kind: 'row'; side: FlowSide; row: OverviewRow }
    // The smaller ones of a side, as one.
    | { kind: 'more'; side: FlowSide; rows: OverviewRow[] }
    | { kind: 'total' }
    // What the income left once the expenses were paid.
    | { kind: 'surplus' }
    // What was spent beyond the income: it came out of what the accounts held.
    | { kind: 'deficit' }
  );

export interface FlowLink {
  source: string;
  target: string;
  amount: string;
}

export interface FlowGraph {
  // In the order each column draws them, top to bottom: largest first, then the folded ones, then
  // the surplus or the deficit.
  nodes: FlowNode[];
  links: FlowLink[];
  income: string;
  expense: string;
  // The income less the expenses: below zero the month spent more than it brought in.
  net: string;
}

export const TOTAL_ID = 'total';

/**
 * A month's money as a flow, for the Sankey chart: what came in, by category and debt, on the left;
 * what it all comes to in the middle; what went out, by category and debt, on the right. The two
 * sides of the middle always match: what the income left over flows out beside the expenses, and
 * what was spent beyond it flows in beside the income.
 *
 * Made from the overview's own rows, so a category here is the same money as on its tab.
 */
export function buildFlow(view: OverviewView, limit = FLOW_SIDE_LIMIT): FlowGraph {
  const income = view.income.total;
  const expense = view.expense.total;
  const net = sumMoney([income, negate(expense)]);
  const nodes: FlowNode[] = [];
  const links: FlowLink[] = [];

  if (!isPositive(income) && !isPositive(expense)) {
    return { nodes, links, income, expense, net };
  }

  const side = (type: FlowSide, column: FlowColumn): FlowNode[] => {
    const { shown, more } = foldRows(view[type].rows, limit - 1);
    const sideNodes: FlowNode[] = shown.map((row) => ({
      id: `${type}:${row.key}`,
      column,
      kind: 'row',
      side: type,
      row,
      amount: row.total,
      share: row.share,
      color: sourceColor(row.source),
    }));
    if (more) {
      sideNodes.push({
        id: `${type}:more`,
        column,
        kind: 'more',
        side: type,
        rows: more.rows,
        amount: more.total,
        share: more.share,
        color: NEUTRAL_COLOR,
      });
    }
    return sideNodes;
  };

  const incoming = side('income', 0);
  const outgoing = side('expense', 2);
  const surplus = isPositive(net);
  const deficit = isPositive(negate(net));
  if (deficit) {
    incoming.push({
      id: 'deficit',
      column: 0,
      kind: 'deficit',
      amount: negate(net),
      share: share(negate(net), expense),
      color: MONEY_HEX.negative,
    });
  }
  if (surplus) {
    outgoing.push({ id: 'surplus', column: 2, kind: 'surplus', amount: net, share: share(net, income), color: MONEY_HEX.positive });
  }

  nodes.push(
    ...incoming,
    { id: TOTAL_ID, column: 1, kind: 'total', amount: surplus ? income : expense, share: 1, color: TOTAL_COLOR },
    ...outgoing,
  );
  links.push(
    ...incoming.map((node) => ({ source: node.id, target: TOTAL_ID, amount: node.amount })),
    ...outgoing.map((node) => ({ source: TOTAL_ID, target: node.id, amount: node.amount })),
  );
  return { nodes, links, income, expense, net };
}

// Money strings here are totals, never below zero, but the difference of two can be.
function negate(amount: string): string {
  return amount.startsWith('-') ? amount.slice(1) : `-${amount}`;
}

function isPositive(amount: string): boolean {
  return !amount.startsWith('-') && /[1-9]/.test(amount);
}

function share(part: string, whole: string): number {
  const total = Number(whole);
  return total > 0 ? Number(part) / total : 0;
}
