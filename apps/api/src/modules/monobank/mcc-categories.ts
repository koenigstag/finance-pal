import { folded } from '../external/notifications/notification-text';
import type { FiledUnder, RuleCategoryLike } from '../external/notifications/category-by-rules';

// A purchase's MCC (ISO 18245, the merchant's line of business) as a hint to the category, when
// nothing surer is there. Categories here are the group's own, named by people in any language,
// so each kind of spending carries the beginnings of words its category is likely to be called by,
// in English, Ukrainian and Russian.
//
// Deliberately cautious, as Sure's table is: an MCC says what the shop sells, not what the money was
// for, and a wrong category is worse than none. Money moved rather than spent — cash, transfers,
// top-ups — and gambling have no entry. Where the group has more than one category that fits, none
// is chosen, unless they're one category and its own subcategories.

interface SpendingKind {
  // The starts of words a category for it would be called by: several words must appear together,
  // and one marked = must be the whole word ("=car" isn't "care").
  names: readonly string[];
  mccs: readonly number[];
  ranges?: readonly (readonly [number, number])[];
}

const KINDS: Record<string, SpendingKind> = {
  groceries: {
    names: ['grocer', 'supermarket', 'продукт', 'супермаркет', 'бакалі'],
    mccs: [5411, 5422, 5441, 5451, 5462, 5499],
  },
  eatingOut: {
    names: ['restaurant', 'cafe', 'café', 'dining', 'eating out', 'fast food', 'кафе', 'ресторан', 'фастфуд', 'кав\'ярн', 'кофейн'],
    mccs: [5811, 5812, 5813, 5814],
  },
  car: {
    names: ['=car', '=cars', '=auto', 'fuel', 'petrol', 'gas station', 'авто', 'машин', 'пальн', 'бензин', 'заправк', 'топлив'],
    mccs: [5172, 5532, 5533, 5541, 5542, 5983, 7523, 7531, 7534, 7535, 7538, 7542, 7549],
  },
  transport: {
    names: ['transport', 'taxi', 'transit', 'транспорт', 'таксі', 'такси', 'проїзд', 'проезд'],
    mccs: [4111, 4112, 4121, 4131, 4789],
  },
  travel: {
    names: ['travel', 'trip', 'vacation', 'holiday', 'hotel', 'подорож', 'путешеств', 'відпуст', 'отпуск', 'відпочин', 'отдых', 'готел', 'гостиниц'],
    mccs: [4411, 4457, 4511, 4582, 4722, 7011, 7012, 7032, 7033, 7512, 7513, 7519],
    ranges: [
      [3000, 3299],
      [3351, 3441],
      [3501, 3999],
    ],
  },
  entertainment: {
    names: ['entertainment', '=fun', 'leisure', 'cinema', 'movie', 'розваг', 'развлеч', 'дозвілл', 'досуг', 'кіно', 'кино'],
    mccs: [7829, 7832, 7841, 7911, 7922, 7929, 7933, 7941, 7991, 7993, 7994, 7996, 7998, 7999],
  },
  health: {
    names: ['health', 'medic', 'pharmac', 'doctor', 'здоров', 'медиц', 'аптек', 'лікар', 'лечени', 'лікуван', 'врач'],
    mccs: [5122, 5912, 5975, 5976, 8011, 8021, 8031, 8041, 8042, 8043, 8049, 8050, 8062, 8071, 8099],
  },
  beauty: {
    names: ['beauty', 'personal care', 'salon', 'cosmetic', 'краса', 'красот', 'догляд', 'уход', 'салон', 'косметик'],
    mccs: [5977, 7230, 7297, 7298],
  },
  sport: {
    names: ['sport', 'fitness', 'gym', 'спорт', 'фітнес', 'фитнес'],
    mccs: [5655, 5940, 5941, 7997],
  },
  clothes: {
    names: ['cloth', 'apparel', 'fashion', 'shoes', 'одяг', 'одежд', 'взутт', 'обув'],
    mccs: [5137, 5139, 5611, 5621, 5631, 5651, 5661, 5681, 5691, 5697, 5698, 5699],
  },
  kids: {
    names: ['=kid', '=kids', 'child', 'baby', 'toys', 'діт', 'дит', 'дет', 'ребен', 'іграшк', 'игрушк'],
    mccs: [5641, 5945],
  },
  electronics: {
    names: ['electronic', 'gadget', 'техні', 'техни', 'електронік', 'электроник', 'гаджет'],
    mccs: [4812, 5045, 5722, 5732, 5734, 5946],
  },
  home: {
    names: ['home', 'house', 'furniture', 'repair', '=дім', '=дом', 'господар', 'хозяй', 'побут', '=быт', 'меблі', 'мебел', 'ремонт'],
    mccs: [1520, 1711, 1731, 1740, 1750, 1761, 1771, 5039, 5200, 5211, 5231, 5251, 5261, 5712, 5713, 5714, 5718, 5719, 5950],
  },
  books: {
    names: ['book', 'книг', 'книж'],
    mccs: [2741, 5192, 5942, 5994],
  },
  pets: {
    names: ['=pet', '=pets', 'animal', 'тварин', 'животн', 'питомц', 'улюблен', 'зоо'],
    mccs: [742, 5995],
  },
  shopping: {
    names: ['shopping', 'purchase', 'покупк', 'шопінг', 'шопинг'],
    mccs: [5094, 5300, 5309, 5310, 5311, 5331, 5399, 5931, 5943, 5944, 5947, 5948, 5949, 5970, 5992, 5999],
  },
  phone: {
    names: ['phone', 'mobile', 'internet', 'telecom', 'зв\'язок', 'связь', 'мобільн', 'мобильн', 'телефон', 'інтернет', 'интернет'],
    mccs: [4813, 4814, 4816, 4899],
  },
  utilities: {
    names: ['utilit', 'bills', 'комунал', 'коммунал', 'квартплат'],
    mccs: [4900],
  },
  insurance: {
    names: ['insurance', 'страхув', 'страхов'],
    mccs: [5960, 6300],
  },
  rent: {
    names: ['=rent', 'rental', 'оренд', 'аренд', 'житл', 'жиль'],
    mccs: [6513],
  },
  education: {
    names: ['education', 'course', 'study', 'school', 'освіт', 'образован', 'навчан', 'обучен', 'курс', 'школ'],
    mccs: [8211, 8220, 8241, 8244, 8249, 8299],
  },
  charity: {
    names: ['charity', 'donation', 'благодійн', 'благотвор', 'донат', 'пожертв'],
    mccs: [8398, 8661],
  },
  taxes: {
    names: ['=tax', '=taxes', 'податк', 'налог'],
    mccs: [9211, 9222, 9311, 9399],
  },
  subscriptions: {
    names: ['subscription', 'підписк', 'подписк'],
    mccs: [5968],
  },
};

// Where an MCC fits more than one kind, the narrower first: fuel is a car's before it's transport,
// a phone is electronics before shopping.
const FALLBACKS: Record<string, readonly string[]> = {
  car: ['transport'],
  clothes: ['shopping'],
  kids: ['shopping'],
  electronics: ['shopping'],
  books: ['shopping'],
  sport: ['shopping'],
  home: ['shopping'],
  phone: ['utilities'],
  eatingOut: [],
};

// Money moved rather than spent, or that people keep apart: cash, transfers, top-ups, quasi-cash,
// gambling. An MCC like these files nothing, even through what was learned from earlier lines.
export const MOVEMENT_MCCS: ReadonlySet<number> = new Set([4829, 6010, 6011, 6012, 6050, 6051, 6211, 6529, 6530, 6534, 6536, 6537, 6538, 6539, 6540, 7800, 7801, 7802, 7995, 9405]);

function kindsOf(mcc: number): string[] {
  for (const [key, kind] of Object.entries(KINDS)) {
    if (kind.mccs.includes(mcc) || kind.ranges?.some(([from, to]) => mcc >= from && mcc <= to)) {
      return [key, ...(FALLBACKS[key] ?? [])];
    }
  }
  return [];
}

/**
 * The expense category of the group an MCC suggests, or null when none clearly does: no category
 * named like the kind of spending it is, or several unrelated ones. A category and its own
 * subcategories count as one, and the category is chosen — what's certain is the family, not the
 * subcategory — unless the subcategory alone is named so.
 */
export function categoryByMcc<T extends RuleCategoryLike & { name: string }>(categories: readonly T[], mcc: number): FiledUnder | null {
  if (MOVEMENT_MCCS.has(mcc)) {
    return null;
  }
  const inUse = categories.filter((category) => category.type === 'expense' && !category.archived);
  const byId = new Map(inUse.map((category) => [category.id, category]));

  for (const key of kindsOf(mcc)) {
    const names = KINDS[key].names.map((name) => folded(name));
    const matching = inUse.filter(
      (category) =>
        (category.parentId === null || byId.has(category.parentId)) && names.some((name) => namedLike(category.name, name)),
    );
    if (matching.length === 0) {
      continue;
    }
    const roots = new Set(matching.map((category) => category.parentId ?? category.id));
    if (roots.size !== 1) {
      return null;
    }
    const [root] = roots;
    if (matching.length === 1 && matching[0].parentId !== null) {
      return { categoryId: root, subcategoryId: matching[0].id };
    }
    return { categoryId: root, subcategoryId: null };
  }
  return null;
}

// Whether a word of the name starts with `start` (is it, for one marked =), or, for a start of
// several words, the name has them together.
function namedLike(name: string, start: string): boolean {
  const words = folded(name.normalize('NFC'));
  if (start.includes(' ')) {
    return words.includes(start);
  }
  const split = words.split(/[^\p{L}\p{N}']+/u);
  if (start.startsWith('=')) {
    return split.includes(start.slice(1));
  }
  return split.some((word) => word.startsWith(start));
}
