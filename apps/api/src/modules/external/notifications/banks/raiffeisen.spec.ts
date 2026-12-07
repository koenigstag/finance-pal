import { parseRaiffeisenNotification as parse } from './raiffeisen';

// The wording is Raiffeisen's own, from notifications its customers received between 2020 and
// 2026; card numbers, accounts, balances and names are made up.

const expense = (amount: string, counterparty: string | null, card: string | null) => ({
  kind: 'movement',
  type: 'expense',
  amount,
  currency: 'UAH',
  counterparty,
  card,
});
const income = (amount: string, counterparty: string | null, card: string | null) => ({
  kind: 'movement',
  type: 'income',
  amount,
  currency: 'UAH',
  counterparty,
  card,
});

describe('parseRaiffeisenNotification', () => {
  it("reads a payment abroad as what left the card, at the bank's rate", () => {
    // 9.99 × 44.7688 = 447.240312
    expect(
      parse(
        '9.99 EUR (kurs 44.7688) UAH 30.11.24 05:18Visa Signature *1111 splata za tovar/poslugu. NETFLIX INTERNATIONAL B.V. Orientovnyi zalyshok:2709.76UAH.',
      ),
    ).toEqual(expense('447.24', 'NETFLIX INTERNATIONAL B.V', '1111'));
  });

  it('reads the older payments abroad, which have no word for the operation', () => {
    expect(
      parse('20.00 USD kurs 38.8345UAH 10.03.24 15:37 Mastercard Platinum*2222. CHATGPT SUBSCRIPTION. Orientovnyi zalyshok:8023.60UAH.'),
    ).toEqual(expense('776.69', 'CHATGPT SUBSCRIPTION', '2222'));
    expect(
      parse('21.16 EUR conversion rate 39.1966UAH 19.11.22 21:01 Visa Raifcard +*3333. IDEA SUSANJ KASA 2. Approximate balance:1226.29UAH.'),
    ).toEqual(expense('829.40', 'IDEA SUSANJ KASA 2', '3333'));
  });

  it('reads money sent to your card, from the other card to yours', () => {
    expect(
      parse('120.00 UAH 01.10.25 13:38 Mastercard 100 days *4444 perekaz na vashu kartku Visa Signature  *5555. Zalyshok: 2742.42 UAH'),
    ).toEqual(income('120.00', null, '5555'));
  });

  it('reads money credited to the account, which names no payer', () => {
    expect(parse('14.02.26  Зарахування коштів 4500.00 UAH на 2620000000001. Баланс: 4644.59 UAH')).toEqual(income('4500.00', null, null));
    expect(parse('06.01.22 зараховано 1323.67 UAH на рахунок 1234567890. Баланс: 1323.67 UAH ║ Raiffeisen')).toEqual(
      income('1323.67', null, null),
    );
    expect(parse('28.04.25 на рахунок UA**1234567890(UAH) зараховано 300.00 UAH. ║ OLD Raiffeisen')).toEqual(income('300.00', null, null));
  });

  it('reads a payment in every language the bank writes, the shop as the note', () => {
    expect(parse('23.09.20 19:29 Visa Gold*6666 splata za tovar/poslugu 869.04 UAH RAIFFEISEN ONLINE UAH. Dostupna suma 3849.95 UAH')).toEqual(
      expense('869.04', 'RAIFFEISEN ONLINE UAH', '6666'),
    );
    expect(
      parse('22.05.21 04:06 Mastercard Platinum*9999 сплата за товар/послугу 150.00 UAH Сільпо. Орієнтовний залишок 5445.50 UAH ║ Raiffeisen'),
    ).toEqual(expense('150.00', 'Сільпо', '9999'));
    expect(
      parse('18.11.20 17:26 Visa Signature*7777 оплата за товар/услугу 405.00 UAH Lapsha Bar Prospekt. Доступная сумма: 3403.41 UAH ║ Raiffeisen'),
    ).toEqual(expense('405.00', 'Lapsha Bar Prospekt', '7777'));
    expect(parse('18.02.21 09:06 Visa Signature*8888 purchase 85.00 UAH ProstirKavi. Available amount 2345.72 UAH ║ Raiffeisen')).toEqual(
      expense('85.00', 'ProstirKavi', '8888'),
    );
  });

  it('reads cash taken out and put in', () => {
    expect(
      parse('27.09.20 18:09 Mastercard Gold Debit*1212 отримання готівки 100.00 UAH BRANCH 10026-045. Доступна сума 4428.56 UAH. ║ Raiffeisen'),
    ).toEqual(expense('100.00', 'BRANCH 10026-045', '1212'));
    expect(
      parse(
        '08.11.21 12:21 Mastercard Platinum*1313 поповнення на суму 6600.00 UAH в банкоматі ATM5073 RBA GOLOSIYIV доступна сума 8089.00 UAH ║ Raiffeisen',
      ),
    ).toEqual(income('6600.00', 'в банкоматі ATM5073 RBA GOLOSIYIV', '1313'));
  });

  it('reads transfers out and in', () => {
    expect(parse('07.03.21 15:29 Visa Gold*3434 переказ коштів 302.00 UAH RAIFFEISEN ONLINE UAH. Доступна сума 58.03 UAH ║ Raiffeisen')).toEqual(
      expense('302.00', 'RAIFFEISEN ONLINE UAH', '3434'),
    );
    expect(parse('06.01.22 14:17 perekaz koshtiv 200.00 UAH z kartky Visa Instant*5656 RAIFFEISEN ONLINE UAH. Dostupna suma 7532.01 UAH')).toEqual(
      expense('200.00', 'RAIFFEISEN ONLINE UAH', '5656'),
    );
    expect(
      parse('09.06.21 15:25 Visa Signature*7878 зарахування С2С переказу на картку 5500.00 UAH FUIB MoneyTransfer. Доступна сума: 30697.78 UAH ║ Raiffeisen'),
    ).toEqual(income('5500.00', 'FUIB MoneyTransfer', '7878'));
    expect(
      parse('02.10.20 19:00 Visa Gold*9090 зачисление С2С перевода на карту 1300.00 UAH SPORTBANK. Доступная сумма: 3000.00 UAH ║ Raiffeisen'),
    ).toEqual(income('1300.00', 'SPORTBANK', '9090'));
    expect(
      parse(
        '26.10.21 z rakhunku 0000000000(UAH) perekazano 1879.63 UAH na pogashennya platezhu za kredytnoyu kartkoyu. Perevirka balansu ONLINE: http://bit.ly/example',
      ),
    ).toEqual(expense('1879.63', 'na pogashennya platezhu za kredytnoyu kartkoyu', null));
  });

  it('reads a refund as money coming back', () => {
    expect(parse('31.03.21 10:37 Mastercard Platinum*1313, povernennia sumy 1.04 UAH UBER    PENDING. Dostupna suma 1639.50 UAH')).toEqual(
      income('1.04', 'UBER PENDING', '1313'),
    );
  });

  it('reads a salary, its words as the note', () => {
    expect(parse('Зарахування заробітної плати 29517.14 UAH 26.02.21 на рахунок 1234567890(UAH). ║ Raiffeisen')).toEqual(
      income('29517.14', 'Зарахування заробітної плати', null),
    );
    expect(
      parse('Zarakhuvannia zarobitnoi platy 25753.26 UAH 30.09.20 na rakhunok 0000000000(UAH). Perevirka balansu ONLINE: http://bit.ly/example'),
    ).toEqual(income('25753.26', 'Zarakhuvannia zarobitnoi platy', null));
    expect(parse('29.03.24 Zarplata 57142.73 UAH. Zarakhovano na UA**1234567890. Dostupna suma: 3907.14 UAH')).toEqual(
      income('57142.73', 'Zarplata', null),
    );
  });

  it('reads it as a phone forwards it: a title, and the text again, whole or cut short', () => {
    const text =
      '9.99 EUR (kurs 44.7688) UAH 30.11.24 05:18Visa Signature *1111 splata za tovar/poslugu. NETFLIX INTERNATIONAL B.V. Orientovnyi zalyshok:2709.76UAH.';
    const read = expense('447.24', 'NETFLIX INTERNATIONAL B.V', '1111');
    expect(parse(['MyRaif', text, text].join('\n'))).toEqual(read);
    expect(parse(['MyRaif', `${text.slice(0, 80)}…`, text].join('\n'))).toEqual(read);
  });

  it('takes a sign before the amount as the way the money went, should the bank print one', () => {
    expect(parse('MyRaif\n−125,50 ₴ Сільпо. Залишок: 1 000,00 ₴')).toEqual(expense('125.50', 'Сільпо', null));
  });

  it('records nothing for a one-time code, and never takes its amount for a payment', () => {
    const skip = { kind: 'skip', reason: 'A one-time code' };
    expect(
      parse(
        "09.11.2018 12:02 Karta poluchatelya: 5168 75** **** 0000. Summa: 402 UAH. Kontrol'nyj kod: 67. Odnorazovyj parol': 000000. Spravka po tel. 0800500500",
      ),
    ).toEqual(skip);
    expect(
      parse(
        "21.11.2024, 19:16. Passcode: 000000. Переказ на рахунок UA1234567890. Сума: 275,98 UAH. Control code: 44. Зв'язок із банком 0 800 500 133 ║ Raiffeisen",
      ),
    ).toEqual(skip);
  });

  it('records nothing for a declined payment', () => {
    expect(parse('07.12.26 14:05 Visa Signature*1111 сплата за товар/послугу 125.50 UAH Сільпо. Операцію відхилено: недостатньо коштів')).toEqual({
      kind: 'skip',
      reason: 'A declined payment',
    });
  });

  it("refuses a payment in another currency when the card's amount isn't given", () => {
    // A card in hryvnias paying dollars, with no rate.
    expect(
      parse('16.01.21 15:19 Visa Signature*7777 оплата за товар/услугу 397.68 USD ORIENTAL DEVLP RIXOS. Ориентировочный баланс 5274.48 UAH'),
    ).toBeNull();
    // Dollars bought with hryvnias: the dollars aren't in it.
    expect(parse('17617.20 UAH 31.03.26 17:51 UA000000000000000000000000001 popovnennia rakhunku. Zalyshok: 700.15 USD')).toBeNull();
  });

  it("refuses a credit that doesn't tell two of the same apart", () => {
    // No balance and no date: a second credit of 152.00 would read as a repeat of this one.
    expect(parse('Na rakhunok UA000000000000000000000000001 zarakhovano 152.00 UAH')).toBeNull();
  });

  it("doesn't take a top-up of a phone or a deposit for money coming in", () => {
    expect(parse('07.12.26 14:05 Visa Signature*1111 поповнення мобільного 50.00 UAH Kyivstar. Залишок: 100.00 UAH')).toBeNull();
    expect(parse('07.12.26 14:05 Visa Signature*1111 списання 5000.00 UAH поповнення депозиту. Залишок: 100.00 UAH')).toEqual(
      expense('5000.00', 'поповнення депозиту', '1111'),
    );
  });

  it("doesn't guess at what it doesn't know", () => {
    // Words for both ways: a shop called "Zarplata".
    expect(parse('07.12.26 14:05 Visa Signature*1111 сплата за товар/послугу 300.00 UAH ZARPLATA UA. Залишок: 100.00 UAH')).toBeNull();
    // An older format with no word for the operation, in the card's own currency.
    expect(parse('Vasha operatsija: 13.02.2014 15:31:14 VISA Gold/000000 14.08 UAH FUDMEREZHA dostupna suma 10.54 UAH')).toBeNull();
    // An offer: a date, but no card, no account and no balance.
    expect(parse('Отримайте кешбек 100.00 UAH за поповнення до 31.12.26')).toBeNull();
    // Not about money at all.
    expect(parse('MyRaif\nВаша картка готова до використання')).toBeNull();
    // Nothing moved.
    expect(parse('0.00 UAH 07.12.26 14:05 Visa Signature *1111 splata za tovar/poslugu. Перевірка картки. Zalyshok: 10.00 UAH')).toBeNull();
    // Far longer than a shop's name: not laid out as the bank's notifications are.
    expect(parse(`07.12.26 14:05 Visa Signature*1111 сплата за товар/послугу 10.00 UAH ${'Щось '.repeat(30)}. Залишок: 1.00 UAH`)).toBeNull();
  });
});
