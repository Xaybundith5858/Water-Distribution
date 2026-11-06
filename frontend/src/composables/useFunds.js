import { useI18n } from 'vue-i18n';
import { kip } from '@/utils/format';

// Warn before Save when money going out is more than the account holds.
// The balance is only sent to roles with money.view; without it there is nothing to compare and the API still refuses.
export function useFunds() {
  const { t } = useI18n();
  return function shortOf(account, amount) {
    if (!account || account.balance == null || !Number.isInteger(amount) || amount <= account.balance) return '';
    return t('errors.INSUFFICIENT_FUNDS', { balance: kip(account.balance) });
  };
}
