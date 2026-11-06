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

// Monday of the week holding a YYYY-MM-DD day
export function weekStart(iso) {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(iso, -((dow + 6) % 7));
}

// Presets offered above every date-range report
export function presets() {
  const today = todayISO();
  const thisMonth = monthRange(monthISO());
  return {
    today: { from: today, to: today },
    thisWeek: { from: weekStart(today), to: today },
    thisMonth: { from: thisMonth.from, to: today },
    lastMonth: monthRange(previousMonth()),
  };
}
