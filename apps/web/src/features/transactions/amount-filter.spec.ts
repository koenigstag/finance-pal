import { describe, expect, it } from 'vitest';
import { amountBounds, filtersByAmount, readAmountCondition } from './amount-filter';

describe('amountBounds', () => {
  it.each([
    ['eq', { amountMin: '100', amountMax: '100' }],
    ['gt', { amountAbove: '100' }],
    ['lt', { amountBelow: '100' }],
    ['gte', { amountMin: '100' }],
    ['lte', { amountMax: '100' }],
  ] as const)('asks for %s 100 as %j', (condition, bounds) => {
    expect(amountBounds({ condition, amount: '100', amountTo: '500' })).toEqual(bounds);
  });

  it('takes a range, or either end of it', () => {
    expect(amountBounds({ condition: 'between', amount: '100', amountTo: '500' })).toEqual({
      amountMin: '100',
      amountMax: '500',
    });
    expect(amountBounds({ condition: 'between', amount: '100' })).toEqual({ amountMin: '100' });
    expect(amountBounds({ condition: 'between', amountTo: '500' })).toEqual({ amountMax: '500' });
  });

  it('asks for nothing without an amount', () => {
    expect(amountBounds({ condition: 'gt' })).toEqual({});
    // The upper end belongs to a range alone.
    expect(amountBounds({ condition: 'lt', amountTo: '500' })).toEqual({});
    expect(filtersByAmount({ condition: 'between' })).toBe(false);
    expect(filtersByAmount({ condition: 'gte', amount: '0.5' })).toBe(true);
  });
});

describe('readAmountCondition', () => {
  it('reads a known condition, and takes anything else for equal to', () => {
    expect(readAmountCondition('lte')).toBe('lte');
    expect(readAmountCondition('between')).toBe('between');
    expect(readAmountCondition('>=')).toBe('eq');
    expect(readAmountCondition(null)).toBe('eq');
  });
});
