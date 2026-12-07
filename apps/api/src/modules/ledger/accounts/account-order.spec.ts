import { sortOrderChanges, type OrderedAccount } from './account-order';

const account = (id: string, sortOrder = 0): OrderedAccount => ({ id, sortOrder });

describe('sortOrderChanges', () => {
  it('numbers the list from 0, in the order given', () => {
    expect(sortOrderChanges([account('cash'), account('card'), account('jar')])).toEqual([
      { id: 'card', sortOrder: 1 },
      { id: 'jar', sortOrder: 2 },
    ]);
  });

  it('closes the gaps and settles the ties an order had', () => {
    expect(sortOrderChanges([account('card', 7), account('cash', 7), account('jar', 5)])).toEqual([
      { id: 'card', sortOrder: 0 },
      { id: 'cash', sortOrder: 1 },
      { id: 'jar', sortOrder: 2 },
    ]);
  });

  it('leaves out the accounts that are already where the order puts them', () => {
    expect(sortOrderChanges([account('cash', 0), account('card', 1)])).toEqual([]);
    // Two swapped, the rest left alone: only the two are written.
    expect(sortOrderChanges([account('cash', 0), account('jar', 2), account('card', 1), account('loan', 3)])).toEqual([
      { id: 'jar', sortOrder: 1 },
      { id: 'card', sortOrder: 2 },
    ]);
  });
});
