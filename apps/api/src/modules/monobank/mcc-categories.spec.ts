import { categoryByMcc } from './mcc-categories';

let next = 0;
const category = (name: string, overrides: { parentId?: string; type?: string; archived?: boolean } = {}) => ({
  id: `c${++next}`,
  name,
  type: overrides.type ?? 'expense',
  parentId: overrides.parentId ?? null,
  archived: overrides.archived ?? false,
});

describe('categoryByMcc', () => {
  it('finds groceries by their name in Ukrainian, Russian and English', () => {
    for (const name of ['Продукти', 'Продукты', 'Groceries']) {
      const groceries = category(name);
      expect(categoryByMcc([category('Кафе'), groceries], 5411)).toEqual({ categoryId: groceries.id, subcategoryId: null });
    }
  });

  it('files fuel under the car before transport, and under transport without a car category', () => {
    const car = category('Авто');
    const transport = category('Транспорт');
    expect(categoryByMcc([transport, car], 5541)).toEqual({ categoryId: car.id, subcategoryId: null });
    expect(categoryByMcc([transport], 5541)).toEqual({ categoryId: transport.id, subcategoryId: null });
  });

  it('takes a whole word where a short one is meant: car is not care', () => {
    expect(categoryByMcc([category('Personal care')], 5541)).toBeNull();
    const car = category('Car');
    expect(categoryByMcc([category('Personal care'), car], 5541)).toEqual({ categoryId: car.id, subcategoryId: null });
  });

  it('chooses the family when a category and its subcategory both fit', () => {
    const transport = category('Транспорт');
    const taxi = category('Таксі', { parentId: transport.id });
    expect(categoryByMcc([transport, taxi], 4121)).toEqual({ categoryId: transport.id, subcategoryId: null });
  });

  it('chooses a subcategory alone named so', () => {
    const food = category('Їжа');
    const cafe = category('Кафе', { parentId: food.id });
    expect(categoryByMcc([food, cafe], 5812)).toEqual({ categoryId: food.id, subcategoryId: cafe.id });
  });

  it('chooses nothing between two unrelated categories that both fit', () => {
    expect(categoryByMcc([category('Кафе'), category('Ресторани')], 5812)).toBeNull();
  });

  it('passes over income, archived categories, and money that is only moved', () => {
    expect(categoryByMcc([category('Продукти', { type: 'income' })], 5411)).toBeNull();
    expect(categoryByMcc([category('Продукти', { archived: true })], 5411)).toBeNull();
    expect(categoryByMcc([category('Перекази')], 4829)).toBeNull();
    expect(categoryByMcc([category('Готівка')], 6011)).toBeNull();
  });

  it('knows an airline or a hotel chain by its range', () => {
    const travel = category('Подорожі');
    expect(categoryByMcc([travel], 3005)).toEqual({ categoryId: travel.id, subcategoryId: null });
    expect(categoryByMcc([travel], 3640)).toEqual({ categoryId: travel.id, subcategoryId: null });
  });

  it('chooses nothing for an MCC it has no kind of spending for', () => {
    expect(categoryByMcc([category('Продукти')], 1234)).toBeNull();
  });
});
