import { convertMoney, isPositiveMoney, parseMoneyInput } from '@ft/shared-contracts';
import { AMOUNT, currencyCode, distinctLines, plainText, withoutCutCopies } from '../notification-text';
import type { NotificationParser } from '../parsed-notification';

// Raiffeisen Bank's notifications (Ukraine: the MyRaif app, before it Raiffeisen Online, and its
// SMS and Viber messages, which say the same). Each is one sentence or a few, and the bank has
// worded them several ways over the years, in Ukrainian, transliterated Ukrainian, Russian and
// English. What they have in common is read here, not each wording on its own:
//
//   9.99 EUR (kurs 44.7688) UAH 30.11.24 05:18 Visa Signature *1111 splata za tovar/poslugu.
//     NETFLIX INTERNATIONAL B.V. Orientovnyi zalyshok:2709.76UAH.                     2024
//   120.00 UAH 01.10.25 13:38 Mastercard 100 days *4444 perekaz na vashu kartku
//     Visa Signature *5555. Zalyshok: 2742.42 UAH                                     2025
//   14.02.26 Зарахування коштів 4500.00 UAH на 2620000000001. Баланс: 4644.59 UAH      2026
//   22.05.21 04:06 Mastercard Platinum*9999 сплата за товар/послугу 15.00 USD MSFT.
//     Орієнтовний залишок 5445.50 UAH ║ Raiffeisen                                   2021
//
// - The money: the first amount with a currency, before the balance.
// - Which way it went: the words for the operation (a payment, a withdrawal, money sent; money
//   credited, a top-up, a refund, a salary). Words for both ways, or for neither, get a 422.
// - The card's currency: the balance's. A payment in another currency comes with the bank's rate
//   into the card's ("kurs 44.7688) UAH") and is recorded as what left the card, 9.99 EUR as
//   447.24 UAH. Without a rate the card's amount isn't known, and it's refused.
// - Who: the shop as the bank prints it, between the last of the operation's own details (its
//   amount, its words, the card, the rate, the date) and the balance.
//
// The idempotency key is the text, so a notification has to tell two payments apart: it carries
// the balance after the payment, or at least the date and the card or account. One with neither
// ("Na rakhunok UA… zarakhovano 152.00 UAH") gets a 422, since a second such credit would read as
// a repeat of the first and be lost.

// A currency as Raiffeisen prints one: an ISO code ("UAH", stuck to the amount or not), or the
// hryvnia's sign or abbreviation. Uppercase only, so "100 days" (a card's name) isn't an amount.
const CURRENCY = String.raw`(?:[A-Z]{3}(?!\p{L})|₴|грн\.?)`;
// An amount and its currency, not part of a longer number, a card or an account ("*5555",
// "0000000000(UAH)"), a time, or a rate's fourth decimal; with the sign, when the bank prints one.
const MONEY = new RegExp(String.raw`(?<![\p{L}\p{N}.,:*/])([+-])? ?(${AMOUNT}) ?(${CURRENCY})`, 'u');

// Words, wherever they stand: JavaScript's \b only knows Latin letters.
const START = String.raw`(?<![\p{L}\p{N}])`;
const END = String.raw`(?![\p{L}\p{N}])`;
const words = (source: string, flags = 'iu') => new RegExp(String.raw`${START}(?:${source})${END}`, flags);

// What the card has left after the operation, in the card's currency.
const BALANCE = new RegExp(
  START +
    String.raw`(?:dostupna suma|orientovn\p{L}* zalyshok|zalyshok|balans|available (?:amount|balance)|approximate balance|` +
    String.raw`доступн\p{L}* сум\p{L}*|ор[iі][єе]нтовн\p{L}* (?:залишок|баланс)|ориентировочн\p{L}* (?:баланс|остаток)|` +
    String.raw`залишок|баланс|остаток)${END}\s*:?\s*-?\s*(?:${AMOUNT})\s*(${CURRENCY})`,
  'giu',
);
// The bank's rate into the card's currency, for a payment in another: "(kurs 44.7688) UAH",
// "kurs 38.8345UAH", "conversion rate 39.1966UAH".
const RATE = new RegExp(String.raw`${START}(?:kurs|курс|conversion rate)${END}\s*:?\s*(\d+(?:[.,]\d+)?)\s*\)?\s*(${CURRENCY})`, 'iu');

// The words for money leaving the card. A transfer "to your card" is money arriving instead.
const EXPENSE = words(
  [
    String.raw`splata za tovar(?:\/poslugu)?|сплата за товар(?:\/послугу)?|оплата за товар(?:\/услугу)?|purchase`,
    String.raw`otrymannia gotivky|отримання готівки|получение наличных|cash withdrawal`,
    String.raw`perekaz koshtiv(?! na vash)(?: z kartky)?|переказ коштів(?! на ваш)(?: з картки)?|перевод средств(?: с карты)?|transfer transaction`,
    String.raw`spysan\p{L}*|списан\p{L}*|perekazano|переказано`,
  ].join('|'),
  'giu',
);
// The words for money arriving. A top-up of a phone or a deposit, or a loan's repayment, is money
// leaving: those get no direction from these words.
const INCOME = words(
  [
    String.raw`zarakhuvann\p{L}*|зарахуванн\p{L}*|zarakhovano|зараховано|зачислен\p{L}*`,
    String.raw`popovnenn\p{L}*(?!\p{L})(?! (?:mobil|telef|depoz|vkladu))|поповненн\p{L}*(?!\p{L})(?! (?:мобільн|телефон|депозит|вкладу))`,
    String.raw`povernenn\p{L}*(?!\p{L})(?! (?:kredyt|pozyk))|поверненн\p{L}*(?!\p{L})(?! (?:кредит|позик))|возврат\p{L}*|refund`,
    String.raw`perekaz(?: koshtiv)? na vashu kartku|переказ(?: коштів)? на вашу картку`,
    String.raw`zarplat\p{L}*|зарплат\p{L}*|zarobitn\p{L}* platy|заробітн\p{L}* плати|salary payment`,
  ].join('|'),
  'giu',
);
// A salary names no payer: its words are the note, as the bank prints them.
const SALARY = words(
  String.raw`(?:(?:zarakhuvann|зарахуванн|зачислен)\p{L}* )?(?:zarobitn\p{L}* platy|заробітн\p{L}* плати|zarplat\p{L}*|зарплат\p{L}*)|salary payment`,
);

const DATE_TIME = /(?<!\d)\d{2}\.\d{2}\.(?:\d{4}|\d{2})(?!\d)(?:,? \d{2}:\d{2}(?::\d{2})?)?/gu;
const CARD = /\*\s?\d{4}(?!\d)/gu;
// Money sent to your card from another names the other card first, then yours.
const TO_YOUR_CARD = words(String.raw`perekaz(?: koshtiv)? na vashu kartku|переказ(?: коштів)? на вашу картку`);
// A card, an IBAN ("UA**1234567890") or an account number: which money this is about.
const REFERENCE = /\*\s?\d{4}(?!\d)|UA[\d*]{6,}|(?<!\d)\d{10,}(?!\d)/u;

const ONE_TIME_CODE = words(String.raw`одноразов\p{L}*|odnorazov\p{L}*|passcode|пароль|parol|otp`);
const DECLINED = words(
  String.raw`в[iі]дхилен\p{L}*|vidkhylen\p{L}*|в[iі]дмов\p{L}*|vidmov\p{L}*|отклонен\p{L}*|отказ\p{L}*|declined|rejected|недостатньо|nedostatn\p{L}*|недостаточно`,
);

// What follows the payment in an SMS or a Viber message, and isn't part of it.
const TRAILER = /\s*║.*$|\.?\s*(?:perevirka balansu|перев[iі]рка балансу|проверка баланса)(?!\p{L}).*$/iu;
// What's left between the operation and the balance when the bank names no shop, only where the
// money went: "на 2620000000001", "na rakhunok 0000000000(UAH)".
const ACCOUNT_ONLY =
  /^(?:(?:na|на|z|з|[iі]з|iz|v|в)\s+)?(?:(?:rakhunok|rakhunku|рахунок|рахунку|счет|счёт|kartku|картку|карту)\s+)?(?:UA)?[\d*]+(?:\s*\([A-Z]{3}\))?$/iu;
// Longer than a card network carries for a shop's name: the text isn't laid out as known.
const LONGEST_NAME = 100;

export const parseRaiffeisenNotification: NotificationParser = (raw) => {
  const text = textOf(raw);
  // Codes stay out of the log, where a text that isn't read would otherwise go whole.
  if (ONE_TIME_CODE.test(text)) {
    return { kind: 'skip', reason: 'A one-time code' };
  }

  // Everything about the operation comes before the balance.
  const balance = [...text.matchAll(BALANCE)].at(-1);
  const head = balance === undefined ? text : text.slice(0, balance.index);
  const operation = MONEY.exec(head);
  if (operation === null) {
    return null;
  }
  if (DECLINED.test(text)) {
    return { kind: 'skip', reason: 'A declined payment' };
  }
  if (balance === undefined && !(has(DATE_TIME, head) && REFERENCE.test(head))) {
    return null;
  }

  const [, sign, printedAmount, printedCurrency] = operation;
  const rate = RATE.exec(head);
  const currency = currencyCode(printedCurrency);
  const cardCurrency = currencyCode(balance?.[1] ?? rate?.[2] ?? printedCurrency);
  let amount = parseMoneyInput(printedAmount);
  if (currency === null || cardCurrency === null || amount === null) {
    return null;
  }
  const abroad = currency !== cardCurrency;
  if (abroad) {
    // What left the card is the amount at the bank's rate; without one in the card's currency, it
    // isn't known.
    if (rate === null || currencyCode(rate[2]) !== cardCurrency) {
      return null;
    }
    amount = convertMoney(amount, rate[1].replace(',', '.'));
  }
  if (!isPositiveMoney(amount)) {
    return null;
  }

  const directions = new Set<'expense' | 'income'>();
  if (has(EXPENSE, head) || sign === '-') {
    directions.add('expense');
  }
  if (has(INCOME, head) || sign === '+') {
    directions.add('income');
  }
  // Until late 2024 a payment abroad came with no word for the operation, only its rate and the
  // card: "20.00 USD kurs 38.8345UAH 10.03.24 15:37 Mastercard Platinum*2222. CHATGPT…".
  if (directions.size === 0 && abroad && has(CARD, head)) {
    directions.add('expense');
  }
  if (directions.size !== 1) {
    return null;
  }
  const [type] = directions;

  const salary = SALARY.exec(head);
  const counterparty = salary !== null ? salary[0] : nameAfter(head, endOfDetails(head, operation));
  if (counterparty !== null && counterparty.length > LONGEST_NAME) {
    return null;
  }
  return { kind: 'movement', type, amount, currency: cardCurrency, counterparty, card: cardOf(head) };
};

/**
 * The notification as one text: its title, its text and its expanded text, without the copies a
 * phone sends of the same words (an identical line, or one cut short of a longer one), and without
 * what an SMS adds after the payment.
 */
function textOf(raw: string): string {
  return withoutCutCopies(distinctLines(plainText(raw)))
    .join(' ')
    .replace(TRAILER, '')
    .trim();
}

// Where the last of the operation's own details ends: its amount, its words, the card, the rate,
// the date. The shop's name comes after them.
function endOfDetails(head: string, operation: RegExpExecArray): number {
  const ends = [operation.index + operation[0].length];
  for (const pattern of [EXPENSE, INCOME, CARD, DATE_TIME]) {
    for (const match of head.matchAll(pattern)) {
      ends.push(match.index + match[0].length);
    }
  }
  const rate = RATE.exec(head);
  if (rate !== null) {
    ends.push(rate.index + rate[0].length);
  }
  return Math.max(...ends);
}

// The card the money is on: the one the text names, or, of the two a transfer to your card names,
// yours. Null when it names none (an account) or doesn't say which is yours.
function cardOf(head: string): string | null {
  const cards = [...new Set([...head.matchAll(CARD)].map((match) => match[0].replace(/\D/g, '')))];
  if (cards.length === 1 || (cards.length > 1 && has(TO_YOUR_CARD, head))) {
    return cards.at(-1) ?? null;
  }
  return null;
}

// Whether the pattern is anywhere in the text. search(), unlike test(), leaves a global pattern's
// lastIndex alone, so the patterns matchAll() goes through can be asked this too.
function has(pattern: RegExp, text: string): boolean {
  return text.search(pattern) !== -1;
}

function nameAfter(head: string, from: number): string | null {
  const name = head
    .slice(from)
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,:;]+|[\s.,:;]+$/g, '');
  return name === '' || ACCOUNT_ONLY.test(name) ? null : name;
}
