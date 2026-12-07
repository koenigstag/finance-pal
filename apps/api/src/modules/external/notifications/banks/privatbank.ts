import { isPositiveMoney, parseMoneyInput, sumMoney } from '@ft/shared-contracts';
import { AMOUNT, currencyCode, distinctLines, plainText, withoutCutCopies } from '../notification-text';
import type { NotificationParser } from '../parsed-notification';

// PrivatBank's notifications, as Privat24 posts them. One line: the money, what it was, the card,
// the time, then what's left on the card:
//
//   -116₴ Таксі. Uklon 5*11 14:44 Бал. 1 337.10₴
//   -646.75₴ Цифрові товари. Playstation 4*22 19:03 Кешбек 9.70₴ Бал. 4 391.13₴ Кред. ліміт 10 000₴
//   -6€(303.03₴) BIP BIP BUSINESS S.L., ALMARDA 4*22 18:12 Бал. 8 201.64₴
//   +600₴ Зарахування переказу. Іваненко О. 4*22 09:20 Бал. 1 713.25₴
//   -2 153.71UAH Komunalka ta Internet. Teplovi merezhi 5*11 09:47 Komisiia 1UAH Na Skarbnychku
//     6.29UAH Bal. 9 050.25UAH Kred. limit 9 000UAH                       the same, transliterated
//
// - The money: the amount before the description, signed: minus is money leaving the card, plus
//   money arriving. A payment in another currency comes with what it cost in the card's: "-6€
//   (303.03₴)" is recorded as 303.03 UAH. One without the card's amount gets a 422.
// - What it was: Privat24's own category, then the shop or the person ("Таксі. Uklon"), kept
//   whole as the note, so that a category rule can go by either.
// - The card: its first digit and last two ("5*11"). The last two tell apart two cards of the bank
//   in one currency, each its own account.
// - The bank's fee ("Комісія 1₴") is money leaving the card along with a payment, and is taken out
//   of money arriving: "+100.5EUR … Komisiia 0.5EUR Bal. 100EUR", on an empty card.
// - The rounding up into the Скарбничка ("Na Skarbnychku 6.29UAH") is money moved between your
//   own accounts, which a notification can't record: it's left out, and the card's balance is off
//   by it until it's recorded as a transfer.
//
// The older notifications (2019 to 2021, at least) had no sign ("257.50UAH Продукти ТОВ ЛАБР 4*46 11:10 Бал. 4111.73UAH");
// such a notification is read only when its words say which way the money went ("Зарахування
// переказу", "Зняття готівки", "Одержувач: …"). One that names only the shop gets a 422.
//
// The idempotency key is the text, and the balance after each payment makes two alike differ.
// One without a balance gets a 422.

// A currency as Privat24 prints one: its sign, or an ISO code, stuck to the amount or not.
const CURRENCY = String.raw`(?:[A-Z]{3}(?!\p{L})|₴|\$|€|£|грн\.?|ГРН)`;
const SIGNS: Record<string, string> = { $: 'USD', '€': 'EUR', '£': 'GBP', ГРН: 'UAH' };

// The notification's one line, from its start: the signed amount (with the card's, in brackets,
// for a payment in another currency), the description, the card and the time, then the figures.
const OPERATION = new RegExp(
  String.raw`^(?:(?:ПриватБанк|PrivatBank|Приват24|Privat24):\s*)?(?<sign>[+-])?\s?(?<amount>${AMOUNT})\s?(?<currency>${CURRENCY})` +
    String.raw`(?:\s?\(\s?(?<cardAmount>${AMOUNT})\s?(?<cardCurrency>${CURRENCY})\s?\))?` +
    String.raw`\s+(?<description>.+?)\s+\d\*(?<card>\d{2})\s+\d{2}:\d{2}(?!\d)(?<figures>.*)$`,
  'u',
);

// Words, wherever they stand: JavaScript's \b only knows Latin letters.
const START = String.raw`(?<![\p{L}\p{N}])`;
const END = String.raw`(?![\p{L}\p{N}])`;
const words = (source: string) => new RegExp(String.raw`${START}(?:${source})${END}`, 'iu');

// What the card has left: "Бал. 1 337.10₴", "Bal. 100EUR", "Bal:10532.07UAH"; not the bonus
// account's "Бал.Бонус+".
const BALANCE = new RegExp(String.raw`${START}(?:Бал|Bal)[.:]\s?-?\s?(?:${AMOUNT})\s?(?<currency>${CURRENCY})`, 'u');
const FEE_LABEL = words(String.raw`ком[iі]с[iі]я|komisiia|komissia|комиссия`);
const FEE = new RegExp(
  String.raw`${START}(?:ком[iі]с[iі]я|komisiia|komissia|комиссия)\s?:?\s?(?<amount>${AMOUNT})\s?(?<currency>${CURRENCY})`,
  'iu',
);

// In the older notifications, the words for money arriving: credited, a top-up (not of a phone), a refund, a
// salary or a pension, a cashback paid out, money from someone or from your own card, interest.
const INCOME = words(
  [
    String.raw`зарахуванн\p{L}*|zarakhuvann\p{L}*|zarahuvann\p{L}*|зачислен\p{L}*|zachislen\p{L}*`,
    String.raw`поповненн\p{L}*(?!\p{L})(?! мобільн)|popovnenn\p{L}*(?!\p{L})(?! mobiln)|пополнени\p{L}*(?!\p{L})(?! мобильн)|popolneni\p{L}*(?!\p{L})(?! mobiln)`,
    String.raw`поверненн\p{L}*|povernenn\p{L}*|возврат\p{L}*|vozvrat\p{L}*`,
    String.raw`зарплат\p{L}*|zarplat\p{L}*|пенс[iі]\p{L}*|pensi\p{L}*|кешбек|кешбэк|keshbek`,
    String.raw`в[iі]дправник|vidpravnyk|отправитель|переказ в[iі]д|perekaz vid|перевод от`,
    String.raw`переказ з[iі]? (?:сво\p{L}* )?карт\p{L}*|perekaz zi? (?:svo\p{L}* )?kart\p{L}*|перевод с (?:сво\p{L}* )?карт\p{L}*`,
    String.raw`процент\p{L}*|protsent\p{L}*|в[iі]дсотк\p{L}*|vidsotk\p{L}*`,
  ].join('|'),
);
// In the older notifications, the words for money leaving: a payment, cash taken out, money sent to someone, to a
// card or into the Скарбничка, a phone's top-up, the bank's charges.
const EXPENSE = words(
  [
    String.raw`оплата|oplata|сплата|splata|[iі]нтернет-сплата|internet-splata`,
    String.raw`зняття|zniattia|znyattya|снятие`,
    String.raw`одержувач|oderzhuvach|получатель`,
    // Not "Zarahuvannya perekaz na kartu": money credited.
    String.raw`(?<!(?:зарахуванн|zarahuvann|zarakhuvann)\p{L}* )(?:переказ на (?:сво\p{L}* )?карт\p{L}*|perekaz na (?:svo\p{L}* )?kart\p{L}*|перевод на (?:сво\p{L}* )?карт\p{L}*)`,
    String.raw`переказ кошт[iі]в|perekaz koshtiv|переказ в [«"“]?скарбничку|perekaz v [«"“]?skarbnychku`,
    String.raw`поповнення мобільного|popovnennia mobilnoho|пополнение мобильного`,
    String.raw`ком[iі]с[iі]я за|komisiia za|щом[iі]сячний плат[iі]ж|списанн\p{L}*|spysann\p{L}*|списани\p{L}*|spisanie`,
  ].join('|'),
);

// What moves no money, or not yet: the codes and the requests to confirm a payment, and a payment
// the bank declined. Codes stay out of the log, where a text that isn't read would otherwise go.
const ONE_TIME_CODE = words(String.raw`пароль|parol\p{L}*|passcode|otp|одноразов\p{L}*|odnorazov\p{L}*`);
const TO_CONFIRM = words(String.raw`запиту\p{L}* оплату|запрашива\p{L}* оплату|zapytu\p{L}* oplatu`);
const DECLINED = words(String.raw`в[iі]дмова|vidmova|отказ|недостатньо коштів|nedostatno koshtiv|недостаточно средств`);

// Longer than the bank prints for a shop or a person: the text isn't laid out as known.
const LONGEST_NAME = 150;

export const parsePrivatBankNotification: NotificationParser = (raw) => {
  const lines = withoutCutCopies(distinctLines(plainText(raw)));
  const text = lines.join(' ');
  if (ONE_TIME_CODE.test(text)) {
    return { kind: 'skip', reason: 'A one-time code' };
  }
  if (TO_CONFIRM.test(text)) {
    return { kind: 'skip', reason: 'A payment waiting to be confirmed' };
  }
  if (DECLINED.test(text)) {
    return { kind: 'skip', reason: 'A declined payment' };
  }

  const operation = operationIn(lines);
  if (operation === null) {
    return null;
  }
  const { sign, amount: printedAmount, currency: printedCurrency, cardAmount, cardCurrency, description, card, figures } =
    operation;
  const balance = BALANCE.exec(figures);
  if (balance === null) {
    return null;
  }

  // What the card paid: in brackets, for a payment in another currency, else the amount itself.
  // In another currency than the balance's, it isn't what left the card.
  let amount = parseMoneyInput(cardAmount ?? printedAmount);
  const currency = currencyOf(cardCurrency ?? printedCurrency);
  if (amount === null || currency === null || currencyOf(balance.groups?.currency ?? '') !== currency) {
    return null;
  }

  const type = directionOf(sign, description);
  if (type === null) {
    return null;
  }

  if (FEE_LABEL.test(figures)) {
    const fee = FEE.exec(figures)?.groups;
    const feeAmount = fee === undefined ? null : parseMoneyInput(fee.amount);
    // A fee it can't read, or one in another currency than the card's, can't be counted in.
    if (fee === undefined || feeAmount === null || currencyOf(fee.currency) !== currency) {
      return null;
    }
    amount = sumMoney([amount, type === 'expense' ? feeAmount : `-${feeAmount}`]);
  }
  if (!isPositiveMoney(amount)) {
    return null;
  }

  const counterparty = nameOf(description);
  if (counterparty !== null && counterparty.length > LONGEST_NAME) {
    return null;
  }
  return { kind: 'movement', type, amount, currency, counterparty, card };
};

interface Operation {
  sign?: string;
  amount: string;
  currency: string;
  cardAmount?: string;
  cardCurrency?: string;
  description: string;
  card: string;
  figures: string;
}

// The operation's line. A phone may put a title before it ("ПриватБанк"), or the expanded text may
// break it over lines: each line is tried as its start, with what follows it.
function operationIn(lines: string[]): Operation | null {
  for (let index = 0; index < lines.length; index++) {
    const groups = OPERATION.exec(lines.slice(index).join(' '))?.groups;
    if (groups !== undefined) {
      return groups as unknown as Operation;
    }
  }
  return null;
}

// The sign says which way the money went. Without one, as in the older notifications, the words
// do; words for both ways, or for neither, are a guess, and get none.
function directionOf(sign: string | undefined, description: string): 'expense' | 'income' | null {
  if (sign === '-') {
    return 'expense';
  }
  if (sign === '+') {
    return 'income';
  }
  const income = INCOME.test(description);
  const expense = EXPENSE.test(description);
  if (income === expense) {
    return null;
  }
  return income ? 'income' : 'expense';
}

function currencyOf(printed: string): string | null {
  return SIGNS[printed] ?? currencyCode(printed);
}

function nameOf(description: string): string | null {
  const name = description.replace(/\s+/g, ' ').replace(/^[\s.,:;]+|[\s.,:;]+$/g, '');
  return name === '' ? null : name;
}
