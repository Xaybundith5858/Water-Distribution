import { addDays, monthISO, todayISO } from '@/utils/format';

// First and last day of a YYYY-MM month
export function monthRange(period) {
  const [y, m] = period.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { from: `${period}-01`, to: addDays(next, -1) };
}

export function previousMonth(period = monthISO()) {
  const [y, m] = period.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

// Presets offered above every date-range report
export function presets() {
  const today = todayISO();
  const thisMonth = monthRange(monthISO());
  return {
    today: { from: today, to: today },
    thisMonth: { from: thisMonth.from, to: today },
    lastMonth: monthRange(previousMonth()),
  };
}
