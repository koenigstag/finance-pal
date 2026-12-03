import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { TransactionFiltersSheet, type TransactionFilterValues } from './transaction-filters-sheet';

function renderSheet(values: Partial<TransactionFilterValues> = {}) {
  const onChange = vi.fn();
  const onReset = vi.fn();
  const view = render(
    <TransactionFiltersSheet
      open
      onOpenChange={() => undefined}
      values={{ search: '', ...values }}
      onChange={onChange}
      onReset={onReset}
      accounts={[]}
      categories={[]}
    />,
  );
  return { ...view, onChange, onReset };
}

describe('TransactionFiltersSheet: amount', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('applies an amount as it is typed, once typing pauses', () => {
    const { onChange } = renderSheet();
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount from' }), { target: { value: '1 250,5' } });
    expect(onChange).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(300));
    expect(onChange).toHaveBeenCalledWith({ minAmount: '1250.5' });
  });

  it('waits on what is not an amount yet, and marks it', () => {
    const { onChange } = renderSheet();
    const max = screen.getByRole('textbox', { name: 'Amount to' });
    fireEvent.change(max, { target: { value: '1.234' } });

    act(() => vi.advanceTimersByTime(1000));
    expect(onChange).not.toHaveBeenCalled();
    expect(max.getAttribute('aria-invalid')).toBe('true');
  });

  it('clears a bound when the field is emptied', () => {
    const { onChange } = renderSheet({ maxAmount: '500' });
    const max = screen.getByRole('textbox', { name: 'Amount to' });
    expect((max as HTMLInputElement).value).toBe('500');

    fireEvent.change(max, { target: { value: '' } });
    act(() => vi.advanceTimersByTime(300));
    expect(onChange).toHaveBeenCalledWith({ maxAmount: '' });
  });

  it('counts as a filter to reset', () => {
    renderSheet({ minAmount: '100' });
    expect((screen.getByRole('button', { name: 'Reset' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('keeps the amount as typed once the list has it', () => {
    const { rerender, onChange } = renderSheet();
    const min = screen.getByRole('textbox', { name: 'Amount from' });
    fireEvent.change(min, { target: { value: '1 250,5' } });
    act(() => vi.advanceTimersByTime(300));

    rerender(
      <TransactionFiltersSheet
        open
        onOpenChange={() => undefined}
        values={{ search: '', minAmount: '1250.5' }}
        onChange={onChange}
        onReset={() => undefined}
        accounts={[]}
        categories={[]}
      />,
    );
    expect((min as HTMLInputElement).value).toBe('1 250,5');
  });
});
