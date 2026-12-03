import { effectiveRates } from '@ft/shared-contracts';
import { addMonths, monthOf, startingAmount, startOf, sumIn } from './budget-auto-start';

describe('monthOf', () => {
  it('is the first day of the month the moment falls in, in UTC', () => {
    expect(monthOf(new Date('2027-01-01T00:00:00Z'))).toBe('2027-01-01');
    // Already January in Kyiv, still December in UTC.
    expect(monthOf(new Date('2026-12-31T23:30:00Z'))).toBe('2026-12-01');
  });
});

describe('addMonths', () => {
  it('moves across the turn of a year either way', () => {
    expect(addMonths('2027-01-01', -1)).toBe('2026-12-01');
    expect(addMonths('2027-01-01', -3)).toBe('2026-10-01');
    expect(addMonths('2026-12-01', 1)).toBe('2027-01-01');
  });

  it('starts where the month begins in UTC', () => {
    expect(startOf('2027-01-01').toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('startingAmount', () => {
  it('takes the average of the months before, rounded up to a hundred from a thousand on', () => {
    // 7,400.30 over three months is 2,466.77 a month.
    expect(startingAmount({ amount: '2500.00', spent: '7400.30', planned: '0' })).toBe('2500.00');
    expect(startingAmount({ amount: '5000.00', spent: '3300.00', planned: '0' })).toBe('1100.00');
    // A limit below what's usually spent is brought up to it.
    expect(startingAmount({ amount: '1000.00', spent: '9000.00', planned: '0' })).toBe('3000.00');
  });

  it('rounds smaller amounts up to ten', () => {
    expect(startingAmount({ amount: '500.00', spent: '1000.00', planned: '0' })).toBe('340.00');
    expect(startingAmount({ amount: '500.00', spent: '0.03', planned: '0' })).toBe('10.00');
    // Just short of a thousand stays in tens.
    expect(startingAmount({ amount: '500.00', spent: '2985.00', planned: '0' })).toBe('1000.00');
  });

  it('makes room for what is already planned in the month where that is more', () => {
    expect(startingAmount({ amount: '300.00', spent: '600.00', planned: '450.00' })).toBe('450.00');
    expect(startingAmount({ amount: '300.00', spent: '0', planned: '1234.56' })).toBe('1300.00');
  });

  it('keeps the amount the line had when nothing was spent or planned', () => {
    expect(startingAmount({ amount: '6000.00', spent: '0.00', planned: '0.00' })).toBe('6000.00');
  });
});

describe('sumIn', () => {
  const rates = effectiveRates('UAH', { base: 'UAH', rates: { USD: '41.50', EUR: '45.00' } }, null);

  it('values each amount in the currency asked for', () => {
    const amounts = [
      { amount: '100.00', currency: 'UAH' },
      { amount: '10.00', currency: 'USD' },
    ];
    expect(sumIn('UAH', amounts, rates)).toBe('515.00');
  });

  it('converts between two currencies neither of which is the base', () => {
    expect(sumIn('EUR', [{ amount: '45.00', currency: 'USD' }], rates)).toBe('41.50');
  });

  it('leaves out what has no rate', () => {
    expect(sumIn('UAH', [{ amount: '5.00', currency: 'PLN' }, { amount: '1.00', currency: 'UAH' }], rates)).toBe('1.00');
  });
});
