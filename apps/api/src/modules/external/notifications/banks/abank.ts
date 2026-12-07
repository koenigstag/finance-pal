import { isPositiveMoney, parseMoneyInput, sumMoney } from '@ft/shared-contracts';
import { AMOUNT, currencyCode, distinctLines, folded, plainText } from '../notification-text';
import type { NotificationParser } from '../parsed-notification';

// A-Bank's notifications, as its app (àbank24) posts them in 2026. The title is the money; the
// text says what it was, then what's left:
//
//   🛒 -133.40 ₴           title: a category emoji (not always), the signed amount, the currency
//   АТБ                    who the money went to or came from
//   Кешбек: 1.6 ₴          sometimes
//   Комiсiя: 20.00 ₴       the bank's fee, on a transfer to a card: it isn't in the title's amount
//   Баланс: 55 757.11 ₴    on every payment
//
// The 2026 notifications name no card: each of the bank's accounts is told apart by its currency.
// A purchase abroad has its own currency in the title ("🍸 -4 280.00 HUF") and the rate in the
// text; it's read as it is, in that currency, and the account's currency decides what happens.

// The title's line: an optional emoji, then the signed amount and its currency, and nothing else.
const TITLE = new RegExp(String.raw`^(?:\S+ )?([+-]) ?(${AMOUNT}) ?(₴|грн|UAH|[A-Z]{3})$`);
const BALANCE = new RegExp(String.raw`Баланс: ?-?(?:${AMOUNT})`);
const FEE_LABEL = /Ком[iі]с[iі]я/;
const FEE = new RegExp(String.raw`Ком[iі]с[iі]я: ?(${AMOUNT}) ?(₴|грн|UAH|[A-Z]{3})`);
// The labelled figures that follow a name on its line, when the text comes as a single line:
// "АТБ Кешбек: 1.6 ₴ Баланс: 55 757.11 ₴". The labels may carry a Latin i as well.
const FIGURES = /(?:^|\s+)(?:Кешбек|Баланс|Ком[iі]с[iі]я|Кредитн[iі] кошти|Курс)(?=[\s:]|$).*$/;

// Money moved between the account holder's own cards. They are one account in the app, so the
// pair of notifications a move posts (one card's minus, the other's plus) records nothing.
const OWN_CARDS = ['на свою картку', 'зі своєї картки'];
const DECLINED = /відмов|відхилен|недостатньо коштів/;

export const parseABankNotification: NotificationParser = (raw) => {
  const lines = distinctLines(plainText(raw));
  const titleIndex = lines.findIndex((line) => TITLE.test(line));
  if (titleIndex === -1) {
    return null;
  }
  const [, sign, printedAmount, printedCurrency] = TITLE.exec(lines[titleIndex]) as RegExpExecArray;
  const text = lines.filter((_, index) => index !== titleIndex);

  // Every payment says what's left after it. A notification that doesn't isn't one of those this
  // knows, however much it looks like one: better a 422 that gets it looked at than a guess.
  if (!text.some((line) => BALANCE.test(line))) {
    return null;
  }
  if (DECLINED.test(folded(text.join('\n')))) {
    return { kind: 'skip', reason: 'A declined payment' };
  }

  const counterparty = nameIn(text);
  if (counterparty !== null && OWN_CARDS.includes(folded(counterparty))) {
    return { kind: 'skip', reason: 'A move between your own cards' };
  }

  const amount = parseMoneyInput(printedAmount);
  const currency = currencyCode(printedCurrency);
  if (amount === null || currency === null || !isPositiveMoney(amount)) {
    return null;
  }
  if (sign === '+') {
    return { kind: 'movement', type: 'income', amount, currency, counterparty, card: null };
  }

  // The fee leaves the account along with the money, so the expense is the two together.
  const body = text.join('\n');
  if (!FEE_LABEL.test(body)) {
    return { kind: 'movement', type: 'expense', amount, currency, counterparty, card: null };
  }
  const fee = FEE.exec(body);
  const feeAmount = fee === null ? null : parseMoneyInput(fee[1]);
  // A fee it can't read, or one in another currency than the payment, can't be added to it.
  if (fee === null || feeAmount === null || currencyCode(fee[2]) !== currency) {
    return null;
  }
  return { kind: 'movement', type: 'expense', amount: sumMoney([amount, feeAmount]), currency, counterparty, card: null };
};

// The first thing the text says that isn't a labelled figure: the shop, the person, "Заробiтна плата".
function nameIn(text: string[]): string | null {
  for (const line of text) {
    const name = line.replace(FIGURES, '').trim();
    if (name) {
      return name;
    }
  }
  return null;
}
