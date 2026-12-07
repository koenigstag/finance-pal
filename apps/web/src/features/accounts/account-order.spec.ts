import { describe, expect, it } from 'vitest';
import { accountSections, moveInSection, orderedIds, sectionOf } from './account-order';
import type { Account } from './queries';

const account = (id: string, type: Account['type'], balance = '0.00') => ({ id, type, balance }) as Account;
const shape = (sections: ReturnType<typeof accountSections>) =>
  sections.map(({ key, accounts }) => [key, accounts.map((a) => a.id)]);

describe('sectionOf', () => {
  it('lists a debt by who owes whom, anything else by its kind', () => {
    expect(sectionOf(account('wallet', 'regular', '-5.00'))).toBe('regular');
    expect(sectionOf(account('jar', 'savings'))).toBe('savings');
    expect(sectionOf(account('loan', 'debt', '-100.00'))).toBe('owe');
    expect(sectionOf(account('sam', 'debt', '20.00'))).toBe('owed');
    expect(sectionOf(account('done', 'debt', '0.00'))).toBe('settled');
  });
});

describe('accountSections', () => {
  it('puts everyday money first, then what is put aside, then debts — keeping the order within each', () => {
    const accounts = [
      account('sam', 'debt', '20.00'),
      account('card', 'regular'),
      account('jar', 'savings'),
      account('loan', 'debt', '-100.00'),
      account('cash', 'regular'),
    ];

    expect(shape(accountSections(accounts))).toEqual([
      ['regular', ['card', 'cash']],
      ['savings', ['jar']],
      ['owe', ['loan']],
      ['owed', ['sam']],
    ]);
  });
});

describe('moveInSection', () => {
  const sections = accountSections([
    account('cash', 'regular'),
    account('card', 'regular'),
    account('bank', 'regular'),
    account('jar', 'savings'),
  ]);

  it('moves an account among the others in its own section, leaving the rest alone', () => {
    expect(shape(moveInSection(sections, 'regular', 0, 2))).toEqual([
      ['regular', ['card', 'bank', 'cash']],
      ['savings', ['jar']],
    ]);
    // The sections it was given are as they were.
    expect(shape(sections)).toEqual([
      ['regular', ['cash', 'card', 'bank']],
      ['savings', ['jar']],
    ]);
  });
});

describe('orderedIds', () => {
  it('reads the sections one after another, in the order they are shown', () => {
    const sections = accountSections([account('loan', 'debt', '-1.00'), account('jar', 'savings'), account('cash', 'regular')]);
    expect(orderedIds(sections)).toEqual(['cash', 'jar', 'loan']);
  });
});
