import { reaction } from 'mobx';
import { useCallback, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useStores } from '@/stores/stores-context';
import { formatMoney, maskMoney } from './money';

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
 * that shows an amount goes through this; plain formatMoney is for amounts being typed, which
 * whoever is typing them has to see.
 */
export function useFormatMoney(): MoneyFormatter {
  const { i18n } = useTranslation();
  const hidden = useAmountsHidden();
  const locale = i18n.language;
  return useCallback<MoneyFormatter>(
    (amount, currencyCode, options) => (hidden ? maskMoney : formatMoney)(amount, currencyCode, locale, options),
    [hidden, locale],
  );
}
