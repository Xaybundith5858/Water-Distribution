import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { qty, shortDate, todayISO } from '@/utils/format';

// Warnings about entries that look like a slip. Each returns a sentence for RiskDialog, or '' when all is usual.
export const OLD_DAYS = 60;
export const daysBack = (day) => Math.round((Date.parse(`${todayISO()}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86400000);

// More than three times the customer's biggest recent bill; small customers and new agents get some room first
const ROOM = { AGENT: 300, RETAIL: 30 };
const TIMES = 3;

export function useRisks() {
  const { t } = useI18n();

  const oldDate = (day) => (day && daysBack(day) > OLD_DAYS ? t('risk.oldDate', { date: shortDate(day), n: qty(daysBack(day)) }) : '');

  // known: tanks already explained by something else (an agent's washed tanks waiting to be picked up).
  // A failed look-up is thrown so the form stops, as with the "already billed" question.
  async function manyTanks(customer, tanks, known = 0) {
    const room = ROOM[customer?.category] ?? ROOM.RETAIL;
    if (!customer || tanks <= room || tanks <= known) return '';
    let bills = [];
    try {
      bills = (await api(`/sales?customer_id=${customer.id}&status=COMPLETED&limit=10`)).data;
    } catch (err) {
      if (err.status !== 403) throw err; // may record but not look up the list
    }
    const biggest = Math.max(0, ...bills.map((s) => s.tanks?.total || 0));
    if (tanks <= Math.max(room, biggest * TIMES)) return '';
    return biggest ? t('risk.manyTanks', { n: qty(tanks), name: customer.name, max: qty(biggest) }) : t('risk.manyTanksNew', { n: qty(tanks), name: customer.name });
  }

  return { oldDate, manyTanks };
}
