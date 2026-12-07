import { parsePrivatBankNotification as parse } from './privatbank';

// The wording is PrivatBank's own, from notifications its customers received; cards, balances and
// people are made up.

const expense = (amount: string, counterparty: string | null, card: string, currency = 'UAH') => ({
  kind: 'movement',
  type: 'expense',
  amount,
  currency,
  counterparty,
  card,
});
const income = (amount: string, counterparty: string | null, card: string, currency = 'UAH') => ({
  kind: 'movement',
  type: 'income',
  amount,
  currency,
  counterparty,
  card,
});

describe('parsePrivatBankNotification', () => {
  it("reads a payment: the signed amount, Privat24's category and the shop as the note, the card", () => {
    expect(parse('-116₴ Таксі. Uklon 5*11 14:44 Бал. 1 337.10₴')).toEqual(expense('116', 'Таксі. Uklon', '11'));
    expect(parse('-646.75₴ Цифрові товари. Playstation 4*22 19:03 Кешбек 9.70₴ Бал. 4 391.13₴ Кред. ліміт 10 000₴')).toEqual(
      expense('646.75', 'Цифрові товари. Playstation', '22'),
    );
    expect(parse('-20 000₴ Зняття готівки в банкоматі М КИЇВ, ПЛ. ОБОЛОНСЬКА, БУД. 6 5*11 20:28 Бал. 7 129.4₴')).toEqual(
      expense('20000', 'Зняття готівки в банкоматі М КИЇВ, ПЛ. ОБОЛОНСЬКА, БУД. 6', '11'),
    );
  });

  it('reads money coming in', () => {
    expect(parse('+600₴ Зарахування переказу. Іваненко О. 4*22 09:20 Бал. 1 713.25₴ Кред. ліміт 10 000₴')).toEqual(
      income('600', 'Зарахування переказу. Іваненко О', '22'),
    );
    expect(parse('+10 809.38₴ Зарплата, ТОВ УКРАЇНА 5*11 16:33 Бал. 10 809.38₴')).toEqual(
      income('10809.38', 'Зарплата, ТОВ УКРАЇНА', '11'),
    );
    expect(parse('+104₴ Повернення. Таксі. Bolt 5*11 20:36 Бал. 1 211.26₴')).toEqual(income('104', 'Повернення. Таксі. Bolt', '11'));
    expect(parse('+799.59₴ Національний кешбек 5*11 23:40 Бал. 1 418.24₴')).toEqual(income('799.59', 'Національний кешбек', '11'));
  });

  it('goes by the sign, whatever the words', () => {
    expect(parse('-350₴ Поповнення мобільного. LifeCell 5*11 22:38 Бал. 1 066.58₴')).toEqual(
      expense('350', 'Поповнення мобільного. LifeCell', '11'),
    );
    expect(parse('+500₴ Поповнення картки в Банкоматі М КИЇВ, ВУЛ. ХРЕЩАТИК, БУД. 1 4*22 17:12 Бал. 1 213.25₴')).toEqual(
      income('500', 'Поповнення картки в Банкоматі М КИЇВ, ВУЛ. ХРЕЩАТИК, БУД. 1', '22'),
    );
  });

  it("reads a payment in another currency as what it cost in the card's", () => {
    expect(parse('-6€(303.03₴) BIP BIP BUSINESS S.L., ALMARDA 4*22 18:12 Кешбек 9.09₴ Бал. 8 201.64₴ Кред. ліміт 15 000₴')).toEqual(
      expense('303.03', 'BIP BIP BUSINESS S.L., ALMARDA', '22'),
    );
    expect(parse('-1.12$(49.56₴) Дім та ремонт. AliExpress 5*11 14:04 Бал. 718.02₴')).toEqual(
      expense('49.56', 'Дім та ремонт. AliExpress', '11'),
    );
    expect(parse('-31.23EUR(1 593.37UAH) MERCADONA AVDA 9 DE OCTUB, GRAO DE SAGUN 4*22 18:44 Bal. 8 606.16UAH Kred. limit 15 000UAH')).toEqual(
      expense('1593.37', 'MERCADONA AVDA 9 DE OCTUB, GRAO DE SAGUN', '22'),
    );
  });

  it("reads a card in another currency in that currency", () => {
    expect(parse('-30.00$ Комп. техніка GRAMMARLY CO*NSV9N2V, SAN FRANCISCO 4*33 16:56 Бал. 4.87$')).toEqual(
      expense('30.00', 'Комп. техніка GRAMMARLY CO*NSV9N2V, SAN FRANCISCO', '33', 'USD'),
    );
  });

  it('counts the fee in: with money going out, and taken from money coming in', () => {
    expect(parse('-428.16₴ Комуналка та Інтернет. Теплопостачання 5*11 01:08 Комісія 1₴ Бал. 1 778.2₴')).toEqual(
      expense('429.16', 'Комуналка та Інтернет. Теплопостачання', '11'),
    );
    expect(parse('+502.51₴ Зарахування переказу. Іваненко О. 5*11 11:06 Комісія 2.51₴ Бал. 2 451.58₴')).toEqual(
      income('500.00', 'Зарахування переказу. Іваненко О', '11'),
    );
    // On an empty card: 100.5 arrived, the balance is 100.
    expect(parse('+100.5EUR zi svoiei kartky *0241 5*44 00:34 Komisiia 0.5EUR Bal. 100EUR')).toEqual(
      income('100.0', 'zi svoiei kartky *0241', '44', 'EUR'),
    );
  });

  it('leaves out the rounding up into the Скарбничка, which is your own money moved', () => {
    expect(
      parse(
        '-2 153.71UAH Komunalka ta Internet. Teplovi merezhi 5*11 09:47 Komisiia 1UAH Na Skarbnychku 6.29UAH Bal. 9 050.25UAH Kred. limit 9 000UAH',
      ),
    ).toEqual(expense('2154.71', 'Komunalka ta Internet. Teplovi merezhi', '11'));
  });

  it('reads it as a phone forwards it: a title, and the text again, whole or cut short', () => {
    const text = '-116₴ Таксі. Uklon 5*11 14:44 Бал. 1 337.10₴';
    const read = expense('116', 'Таксі. Uklon', '11');
    expect(parse(['ПриватБанк', text, text].join('\n'))).toEqual(read);
    expect(parse(['Транзакції за рахунками', `${text.slice(0, 25)}…`, text].join('\n'))).toEqual(read);
    expect(parse(`ПриватБанк: ${text}`)).toEqual(read);
  });

  it('reads the older notifications, which have no sign, by their words', () => {
    expect(parse('1428.47UAH Zarahuvannya perekaz na kartu 5*11 19:22 Bal. 2023.15UAH')).toEqual(
      income('1428.47', 'Zarahuvannya perekaz na kartu', '11'),
    );
    expect(parse('114.00UAH Переказ через додаток Приват24. Відправник: Іваненко Олег 5*11 12:05 Бал. 6 307.93UAH')).toEqual(
      income('114.00', 'Переказ через додаток Приват24. Відправник: Іваненко Олег', '11'),
    );
    expect(parse('7009.88UAH Переказ зі своєї карти 5*11 23:52 Бал. 6 615.41UAH Бал.Бонус+ 211.85UAH')).toEqual(
      income('7009.88', 'Переказ зі своєї карти', '11'),
    );
    expect(parse('0.36USD Зарахування процентів за договором «Приват-вклад» 5*11 06:12 Бал. 0.72USD')).toEqual(
      income('0.36', 'Зарахування процентів за договором «Приват-вклад»', '11', 'USD'),
    );
    expect(parse('375.00UAH Переказ через додаток Приват24. Одержувач: Іваненко Олег 4*22 10:01 Бал. 1492.54UAH')).toEqual(
      expense('375.00', 'Переказ через додаток Приват24. Одержувач: Іваненко Олег', '22'),
    );
    expect(parse('20000.00UAH Зняття готівки в банкоматі Київ, вул. Хрещатик, буд. 1 4*22 14:33 Бал. 17540.65UAH')).toEqual(
      expense('20000.00', 'Зняття готівки в банкоматі Київ, вул. Хрещатик, буд. 1', '22'),
    );
    expect(parse('ПриватБанк: 60.00UAH Iнтернет-сплата 4*22 09:43 Бал. 549.91UAH')).toEqual(expense('60.00', 'Iнтернет-сплата', '22'));
    expect(parse('204.00UAH Popovnennia mobilnoho: +380000000000 5*11 08:27 Komisiia 4.00UAH Na Skarbnychku 6.00UAH Bal. 6 228.00UAH')).toEqual(
      expense('208.00', 'Popovnennia mobilnoho: +380000000000', '11'),
    );
    expect(parse('1.89UAH Переказ в «Скарбничку» 26**02 Округлення залишку по картці до 10UAH . 5*11 06:15 Бал. 1 868.00UAH')).toEqual(
      expense('1.89', 'Переказ в «Скарбничку» 26**02 Округлення залишку по картці до 10UAH', '11'),
    );
  });

  it("doesn't guess which way money went in an older one when the words don't say", () => {
    // Only the shop.
    expect(parse('257.50UAH Продукти ТОВ ЛАБР 4*22 11:10 Бал. 4111.73UAH')).toBeNull();
    // A transfer, but which way?
    expect(parse('355.00UAH Переказ через додаток Приват24 4*22 11:49 Бал. 296.04UAH')).toBeNull();
  });

  it('records nothing for a code, a payment waiting to be confirmed, or one declined', () => {
    expect(
      parse('Pidtverdit oplatu 730.00 UAH. Spivrobitnyk banku nikoly ne zapytue paroli. Nikomu ne peredavaite cei parol: 00000000'),
    ).toEqual({ kind: 'skip', reason: 'A one-time code' });
    expect(parse('Підтвердження операцій\nWFP.UKLON.UA запитує оплату 1.00 UAH')).toEqual({
      kind: 'skip',
      reason: 'A payment waiting to be confirmed',
    });
    expect(parse('ВІДМОВА. Недостатньо коштів. safe2bill.com Сплата 73.62UAH Бал. 9.63UAH 4*22 13:07')).toEqual({
      kind: 'skip',
      reason: 'A declined payment',
    });
  });

  it("doesn't guess at what it doesn't know", () => {
    // No balance: a second taxi in the same minute would read as a repeat of this one.
    expect(parse('-116₴ Таксі. Uklon 5*11 14:44')).toBeNull();
    // In dollars, from a card in hryvnias, without what it cost in hryvnias.
    expect(parse('-1.12$ Дім та ремонт. AliExpress 5*11 14:04 Бал. 718.02₴')).toBeNull();
    // A fee in another currency than the card's.
    expect(parse('-6€(303.03₴) BIP BIP BUSINESS S.L. 4*22 18:12 Комісія 1€ Бал. 8 201.64₴')).toBeNull();
    // An SMS laid out the way of 2013: the card first.
    expect(parse('4*22 18:09OPLATA 123.01UAH (Silpo) Bal:10409.06UAH')).toBeNull();
    // Nothing moved.
    expect(parse('-0.00₴ Перевірка картки 5*11 14:44 Бал. 10.00₴')).toBeNull();
    // Not about money at all.
    expect(parse('ПриватБанк\nРезультат перевірки документів')).toBeNull();
    // Far longer than a shop's name: not laid out as the bank's notifications are.
    expect(parse(`-10₴ ${'Щось '.repeat(40)}5*11 14:44 Бал. 1.00₴`)).toBeNull();
  });
});
