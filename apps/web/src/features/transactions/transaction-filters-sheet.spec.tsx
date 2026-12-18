import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import type { Account } from '@/features/accounts/queries';
import type { Category } from '@/features/categories/queries';
import { NO_CATEGORY, TransactionFiltersSheet, type TransactionFilterValues } from './transaction-filters-sheet';

// jsdom has none of these, which the condition picker calls on the option it opens onto.
Element.prototype.scrollIntoView = vi.fn();
Element.prototype.hasPointerCapture = vi.fn(() => false);

function renderSheet(
  values: Partial<TransactionFilterValues> = {},
  { accounts = [], categories = [] }: { accounts?: Account[]; categories?: Category[] } = {},
) {
  const onChange = vi.fn();
  const sheet = (next: Partial<TransactionFilterValues>) => (
    <TransactionFiltersSheet
      open
      onOpenChange={() => undefined}
      values={{ search: '', amountCondition: 'eq', ...next }}
      onChange={onChange}
      onReset={() => undefined}
      accounts={accounts}
      categories={categories}
    />
  );
  const view = render(sheet(values));
  return { onChange, rerender: (next: Partial<TransactionFilterValues>) => view.rerender(sheet(next)) };
}

const input = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
const condition = () => screen.getByRole('combobox', { name: 'Condition' });

describe('TransactionFiltersSheet: amount', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('applies an amount as it is typed, once typing pauses', () => {
    const { onChange } = renderSheet();
    fireEvent.change(input('Amount'), { target: { value: '1 250,5' } });
    expect(onChange).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(300));
    expect(onChange).toHaveBeenCalledWith({ amount: '1250.5' });
  });

  it('waits on what is not an amount yet, and marks it', () => {
    const { onChange } = renderSheet();
    fireEvent.change(input('Amount'), { target: { value: '1.234' } });

    act(() => vi.advanceTimersByTime(1000));
    expect(onChange).not.toHaveBeenCalled();
    expect(input('Amount').getAttribute('aria-invalid')).toBe('true');
  });

  it('clears the amount when the field is emptied', () => {
    const { onChange } = renderSheet({ amount: '500' });
    expect(input('Amount').value).toBe('500');

    fireEvent.change(input('Amount'), { target: { value: '' } });
    act(() => vi.advanceTimersByTime(300));
    expect(onChange).toHaveBeenCalledWith({ amount: '' });
  });

  it('keeps the amount as typed once the list has it', () => {
    const { rerender } = renderSheet();
    fireEvent.change(input('Amount'), { target: { value: '1 250,5' } });
    act(() => vi.advanceTimersByTime(300));

    rerender({ amount: '1250.5' });
    expect(input('Amount').value).toBe('1 250,5');
  });

  it('shows the condition by its sign', () => {
    renderSheet({ amountCondition: 'gte', amount: '100' });
    expect(condition().textContent).toBe('≥At least');
  });

  it('drops the upper end of a range for any other condition', () => {
    const { onChange } = renderSheet({ amountCondition: 'between', amount: '100', amountTo: '500' });
    fireEvent.click(condition());
    fireEvent.click(screen.getByRole('option', { name: 'More than' }));
    expect(onChange).toHaveBeenCalledWith({ amountCondition: 'gt', amountTo: undefined });
  });

  it('takes both ends of a range', () => {
    const { onChange } = renderSheet({ amountCondition: 'between', amount: '100' });
    expect(input('Amount from').value).toBe('100');

    fireEvent.change(input('Amount to'), { target: { value: '500' } });
    act(() => vi.advanceTimersByTime(300));
    expect(onChange).toHaveBeenCalledWith({ amountTo: '500' });
  });

  it('has one amount field unless it is a range', () => {
    renderSheet({ amountCondition: 'lt' });
    expect(screen.queryByRole('textbox', { name: 'Amount to' })).toBeNull();
  });

  it('counts an amount as a filter to reset, but not a condition alone', () => {
    const reset = () => (screen.getByRole('button', { name: 'Reset' }) as HTMLButtonElement).disabled;
    const { rerender } = renderSheet({ amountCondition: 'gt' });
    expect(reset()).toBe(true);

    rerender({ amountCondition: 'gt', amount: '100' });
    expect(reset()).toBe(false);
  });
});

const account = (id: string, type: Account['type'], { balance = '0.00', archived = false } = {}) =>
  ({ id, name: id, type, balance, archived, icon: null, color: null }) as unknown as Account;
const category = (id: string, type: Category['type'], sortOrder: number) =>
  ({ id, name: id, type, sortOrder, parentId: null, archived: false, icon: null, color: null }) as unknown as Category;

// Each heading of an open picker followed by the options under it, as they read top to bottom.
const pickerLines = () =>
  Array.from(document.querySelectorAll('[data-slot="select-label"], [role="option"]')).map((node) =>
    node.getAttribute('role') === 'option' ? node.textContent : `# ${node.textContent}`,
  );

describe('TransactionFiltersSheet: account', () => {
  it('lists accounts as the accounts page does: by section, archived ones last', () => {
    // As the API sends them: by where they were put, whatever kind each is now.
    renderSheet(
      {},
      {
        accounts: [
          account('loan', 'debt', { balance: '-100.00' }),
          account('old card', 'regular', { archived: true }),
          account('card', 'regular'),
          account('jar', 'savings'),
          account('sam', 'debt', { balance: '20.00' }),
          account('cash', 'regular'),
        ],
      },
    );
    fireEvent.click(screen.getByRole('combobox', { name: 'Account' }));

    expect(pickerLines()).toEqual([
      'All accounts',
      '# Regular',
      'card',
      'cash',
      '# Savings',
      'jar',
      '# I owe',
      'loan',
      '# Owes me',
      'sam',
      '# Archived',
      'old card',
    ]);
  });

  it('gives a single section no heading', () => {
    renderSheet({}, { accounts: [account('card', 'regular'), account('cash', 'regular')] });
    fireEvent.click(screen.getByRole('combobox', { name: 'Account' }));

    expect(pickerLines()).toEqual(['All accounts', 'card', 'cash']);
  });
});

describe('TransactionFiltersSheet: category', () => {
  it('offers what is filed under no category, right after every category', () => {
    const { onChange } = renderSheet({}, { categories: [category('food', 'expense', 0), category('salary', 'income', 0)] });
    fireEvent.click(screen.getByRole('combobox', { name: 'Category' }));

    expect(pickerLines()).toEqual(['All categories', 'No category', 'salary', 'food']);
    fireEvent.click(screen.getByRole('option', { name: 'No category' }));
    expect(onChange).toHaveBeenCalledWith({ categoryId: NO_CATEGORY });
  });

  it('shows the filter for no category as chosen', () => {
    renderSheet({ categoryId: NO_CATEGORY });
    expect(screen.getByRole('combobox', { name: 'Category' }).textContent).toBe('No category');
  });
});
