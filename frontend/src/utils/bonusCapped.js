import { useNotifyStore } from '@/stores/notify';
import { i18n } from '@/i18n';

// A bill for last month changed next month's free tanks, but the agent had already taken more than the new figure:
// the server keeps what was taken and says so (sale.bonus_capped); the owner settles it with the agent
export function bonusCapped(sale) {
  const c = sale?.bonus_capped;
  if (!c) return;
  const [y, m] = c.period.split('-');
  useNotifyStore().error(i18n.global.t('errors.BONUS_CAPPED', { period: `${m}/${y}`, entitled: c.entitled_qty, used: c.used_qty }));
}
