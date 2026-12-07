import { reaction } from 'mobx';
import { useCallback, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useStores } from '@/stores/stores-context';
import { formatMoney, maskMoney, moneySign } from './money';
import { signColor } from './money-colors';

/**
 * Whether privacy mode is hiding amounts. Re-renders whatever calls it when that changes, observer
 * or not, so the one switch reaches every amount on screen.
 */
export function useAmountsHidden(): boolean {
  const { privacy } = useStores();
  return useSyncExternalStore(
    useCallback((onChange: () => void) => reaction(() => privacy.amountsHidden, onChange), [privacy]),
    () => privacy.amountsHidden,
  );
}

export type MoneyFormatter = (
  amount: string,
  currencyCode: string | undefined,
  options?: { currencyDisplay?: 'symbol' | 'narrowSymbol' },
) => string;

/**
 * Amounts the way the app shows them: in the UI's language, and masked in privacy mode. Anything
 * that shows an amount goes through this, or through useFormatBalance for a balance; plain
 * formatMoney is for amounts being typed, which whoever is typing them has to see.
 *
 * Masked, an amount keeps its sign, as a transaction keeps its color: which way money went says
 * nothing of how much.
 */
export function useFormatMoney(): MoneyFormatter {
  return useMoneyFormatter('auto');
}

/**
 * A balance — what an account holds, a total of them, what a budget has left — the way the app
 * shows it: like useFormatMoney, but masked without its sign too, so privacy mode doesn't tell
 * money held from money owed. Goes with useBalanceColor, which holds back the color for the same
 * reason.
 */
export function useFormatBalance(): MoneyFormatter {
  return useMoneyFormatter('never');
}

function useMoneyFormatter(maskedSign: 'auto' | 'never'): MoneyFormatter {
  const { i18n } = useTranslation();
  const hidden = useAmountsHidden();
  const locale = i18n.language;
  return useCallback<MoneyFormatter>(
    (amount, currencyCode, options) =>
      hidden
        ? maskMoney(amount, currencyCode, locale, { ...options, signDisplay: maskedSign })
        : formatMoney(amount, currencyCode, locale, options),
    [hidden, locale, maskedSign],
  );
}

/**
 * The color of a balance, by its sign — or none in privacy mode, where green or red would say what
 * the mask hides. A transaction's color, by its type, stays either way (transactionTypeColor).
 */
export function useBalanceColor(): (amount: string) => string {
  const hidden = useAmountsHidden();
  return useCallback((amount: string) => (hidden ? '' : signColor(moneySign(amount))), [hidden]);
}
