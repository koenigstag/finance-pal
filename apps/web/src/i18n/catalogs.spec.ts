import { describe, expect, it } from 'vitest';
import { en } from './locales/en';
import { ru } from './locales/ru';
import { uk } from './locales/uk';

// The types already hold every catalog to English's keys. What they can't see is a placeholder
// lost or misspelled in translation: "{{amount}}" rendering literally, or an amount silently left out.

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const entries = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      entries.set(path, value);
    } else {
      for (const [nested, text] of flatten(value, path)) {
        entries.set(nested, text);
      }
    }
  }
  return entries;
}

const placeholders = (text: string) => new Set([...text.matchAll(/{{\s*(\w+)\s*}}/g)].map((match) => match[1]));

// A plural form is one of a set ("files_one", "files_few"...): English may say "{{count}}" in some
// of them and not others, and a language with more forms can't take its wording from one in particular.
const PLURAL = /_(zero|one|two|few|many|other)$/;
const base = (key: string) => key.replace(PLURAL, '');

const english = flatten(en as unknown as Tree);
const englishByBase = new Map<string, Set<string>>();
for (const [key, text] of english) {
  const known = englishByBase.get(base(key)) ?? new Set<string>();
  for (const name of placeholders(text)) {
    known.add(name);
  }
  englishByBase.set(base(key), known);
}

describe.each([
  ['ru', ru],
  ['uk', uk],
])('the %s catalog', (_language, catalog) => {
  const translated = flatten(catalog as unknown as Tree);

  it('has every key English has, and no others', () => {
    expect([...translated.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it('fills in only what English fills in', () => {
    const unknown = [...translated].flatMap(([key, text]) =>
      [...placeholders(text)].filter((name) => !englishByBase.get(base(key))?.has(name)).map((name) => `${key}: {{${name}}}`),
    );
    expect(unknown).toEqual([]);
  });

  it('leaves nothing out that English shows, outside plural forms', () => {
    const missing = [...english]
      .filter(([key]) => !PLURAL.test(key))
      .flatMap(([key, text]) =>
        [...placeholders(text)].filter((name) => !placeholders(translated.get(key) ?? '').has(name)).map((name) => `${key}: {{${name}}}`),
      );
    expect(missing).toEqual([]);
  });

  it('has nothing left empty', () => {
    expect([...translated].filter(([, text]) => text.trim() === '').map(([key]) => key)).toEqual([]);
  });
});
