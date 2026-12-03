import { candidateWindow, paymentMatch, type PaymentCandidate, type ReportedPayment } from './payment-match';

const at = new Date('2026-12-03T10:00:00Z');
const hours = (count: number) => new Date(at.getTime() + count * 60 * 60 * 1000);
const days = (count: number) => hours(count * 24);

const planned = (id: string, date: Date, amount: string, extra: Partial<PaymentCandidate> = {}): PaymentCandidate => ({
  id,
  date,
  amount,
  categoryId: null,
  recurringRuleId: null,
  ...extra,
});
const occurrence = (id: string, date: Date, amount: string, extra: Partial<PaymentCandidate> = {}) =>
  planned(id, date, amount, { recurringRuleId: 'rule', ...extra });

const paid = (amount: string, categoryId: string | null = null): ReportedPayment => ({ at, amount, categoryId });

describe('paymentMatch', () => {
  describe("a series' occurrence", () => {
    it('takes a payment made a few days early, or on the day', () => {
      expect(paymentMatch([occurrence('rent', days(3), '12000.00')], paid('12000.00'))?.id).toBe('rent');
      expect(paymentMatch([occurrence('rent', hours(2), '12000.00')], paid('12000'))?.id).toBe('rent');
    });

    it('takes a payment up to a week late, once it has landed on its own', () => {
      expect(paymentMatch([occurrence('rent', days(-7), '12000.00')], paid('12000.00'))?.id).toBe('rent');
      expect(paymentMatch([occurrence('rent', days(-8), '12000.00')], paid('12000.00'))).toBeNull();
    });

    it('is too far off more than three days ahead', () => {
      expect(paymentMatch([occurrence('rent', hours(3 * 24 + 1), '12000.00')], paid('12000.00'))).toBeNull();
    });

    it('takes an amount within 10% of the planned one, as a subscription in dollars comes to', () => {
      expect(paymentMatch([occurrence('netflix', days(1), '400.00')], paid('436.80'))?.id).toBe('netflix');
      expect(paymentMatch([occurrence('netflix', days(1), '400.00')], paid('360.00'))?.id).toBe('netflix');
      expect(paymentMatch([occurrence('netflix', days(1), '400.00')], paid('440.01'))).toBeNull();
      expect(paymentMatch([occurrence('netflix', days(1), '400.00')], paid('359.99'))).toBeNull();
    });
  });

  describe('a one-off plan', () => {
    it('takes a payment made up to three days early, within 10%', () => {
      expect(paymentMatch([planned('plumber', days(2), '1500.00')], paid('1550.00'))?.id).toBe('plumber');
      expect(paymentMatch([planned('plumber', days(4), '1500.00')], paid('1500.00'))).toBeNull();
    });
  });

  describe('what someone entered by hand', () => {
    it('takes the same amount, paid up to a day after it was entered', () => {
      expect(paymentMatch([planned('coffee', hours(-1), '85.00')], paid('85'))?.id).toBe('coffee');
      expect(paymentMatch([planned('coffee', days(-1), '85.00')], paid('85.00'))?.id).toBe('coffee');
      expect(paymentMatch([planned('coffee', hours(-25), '85.00')], paid('85.00'))).toBeNull();
    });

    it('takes nothing but the very amount: a kopiyka off is another payment', () => {
      expect(paymentMatch([planned('coffee', hours(-1), '85.00')], paid('85.01'))).toBeNull();
    });
  });

  it('never takes one filed under another category than the rules gave the payment', () => {
    const rent = occurrence('rent', days(1), '12000.00', { categoryId: 'housing' });

    expect(paymentMatch([rent], paid('12000.00', 'groceries'))).toBeNull();
    expect(paymentMatch([rent], paid('12000.00', 'housing'))?.id).toBe('rent');
    // Either side without one says nothing against it.
    expect(paymentMatch([rent], paid('12000.00'))?.id).toBe('rent');
    expect(paymentMatch([occurrence('rent', days(1), '12000.00')], paid('12000.00', 'groceries'))?.id).toBe('rent');
  });

  it('of several that fit, takes the one for exactly the amount', () => {
    const netflix = occurrence('netflix', days(1), '400.00');
    const spotify = occurrence('spotify', days(2), '390.00');

    expect(paymentMatch([netflix, spotify], paid('390.00'))?.id).toBe('spotify');
    expect(paymentMatch([netflix, spotify], paid('400.00'))?.id).toBe('netflix');
  });

  it("takes none when it can't tell which one it is", () => {
    // Both near enough, neither exactly the amount.
    expect(paymentMatch([occurrence('netflix', days(1), '400.00'), occurrence('spotify', days(2), '390.00')], paid('395.00'))).toBeNull();
    // Both exactly the amount.
    expect(paymentMatch([planned('one', hours(-1), '85.00'), planned('two', hours(-2), '85.00')], paid('85.00'))).toBeNull();
  });

  it('takes none from none', () => {
    expect(paymentMatch([], paid('85.00'))).toBeNull();
  });
});

describe('candidateWindow', () => {
  it('reaches from a week back, for a late bill, to three days ahead, for an early one', () => {
    expect(candidateWindow(at)).toEqual({ from: days(-7), to: days(3) });
  });
});
