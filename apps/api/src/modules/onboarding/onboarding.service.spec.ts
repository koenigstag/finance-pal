import type { ObjectLiteral, Repository } from 'typeorm';
import type { Account, Category, Profile, User } from '@ft/api-database';
import { OnboardingService } from './onboarding.service';
import { ACCOUNT_TEMPLATES } from './templates/account-templates.const';
import { CATEGORY_TEMPLATES } from './templates/category-templates.const';

jest.mock('typeorm-transactional', () => ({
  Transactional: () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) => descriptor,
}));

const GROUP = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

function setup(profileLanguage: string | null) {
  const saved: { accounts: Partial<Account>[]; categories: Partial<Category>[] } = { accounts: [], categories: [] };
  const repository = <T extends ObjectLiteral>(into: Partial<T>[]) =>
    ({
      exists: jest.fn().mockResolvedValue(false),
      create: (row: Partial<T>) => row,
      save: jest.fn(async (rows: Partial<T>[]) => {
        into.push(...rows);
        return rows;
      }),
    }) as unknown as Repository<T>;
  const profiles = {
    findOneBy: jest.fn().mockResolvedValue(profileLanguage === null ? null : { id: USER, language: profileLanguage, mainCurrencyId: 5 }),
  } as unknown as Repository<Profile>;
  const service = new OnboardingService(
    profiles,
    {} as Repository<User>,
    repository<Account>(saved.accounts),
    repository<Category>(saved.categories),
  );
  return { service, saved };
}

describe('OnboardingService.seedGroup', () => {
  it('starts a group in Ukrainian for someone who reads the app in it', async () => {
    const { service, saved } = setup('uk');

    const result = await service.seedGroup(GROUP, USER);

    expect(saved.accounts.map((account) => account.name)).toEqual(['Гаманець', 'Картка']);
    expect(saved.categories.map((category) => category.name)).toContain('Продукти');
    expect(saved.categories.map((category) => category.name)).toContain('Здоров’я');
    expect(saved.accounts.every((account) => account.currencyId === 5)).toBe(true);
    expect(result).toEqual({
      accountsCreated: ACCOUNT_TEMPLATES.filter((template) => template.lang === 'uk').length,
      categoriesCreated: CATEGORY_TEMPLATES.filter((template) => template.lang === 'uk').length,
    });
  });

  it('has every starter account and category in each language', () => {
    const keys = (templates: readonly { key: string; lang: string }[], lang: string) =>
      templates.filter((template) => template.lang === lang).map((template) => template.key).sort();
    for (const lang of ['ru', 'uk']) {
      expect(keys(ACCOUNT_TEMPLATES, lang)).toEqual(keys(ACCOUNT_TEMPLATES, 'en'));
      expect(keys(CATEGORY_TEMPLATES, lang)).toEqual(keys(CATEGORY_TEMPLATES, 'en'));
    }
  });

  it('takes a language with its region as the language alone', async () => {
    const { service, saved } = setup(null);
    await service.seedGroup(GROUP, USER, 'uk-UA');
    expect(saved.accounts.map((account) => account.name)).toEqual(['Гаманець', 'Картка']);
  });

  it('starts a group in English for a language there are no templates in', async () => {
    const { service, saved } = setup('de');
    await service.seedGroup(GROUP, USER);
    expect(saved.accounts.map((account) => account.name)).toEqual(['Wallet', 'Card']);
    expect(saved.categories.length).toBe(CATEGORY_TEMPLATES.filter((template) => template.lang === 'en').length);
  });
});
