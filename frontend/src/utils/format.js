// Display helpers. Amounts arrive from the API as whole kip; nothing here does money arithmetic.
const TZ = 'Asia/Vientiane';
const num = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export const kip = (n) => (n === null || n === undefined || n === '' ? '' : num.format(n));

export const qty = (n) => (n === null || n === undefined ? '' : num.format(n));

// 13400 -> "134", 14867 -> "148.67" (shares are stored x100)
export const share = (x100) => (x100 % 100 === 0 ? num.format(x100 / 100) : (x100 / 100).toFixed(2));
// For washers: a split count shows as whole tanks with "≈" (14867 -> "≈149"); the money is still worked out on the exact share
export const shareTanks = (x100) => (x100 % 100 === 0 ? num.format(x100 / 100) : `≈${num.format(Math.round(x100 / 100))}`);
// Tanks behind money (x100 whole number from the API): whole as is, a share of a bill as about one decimal (231 -> "≈2.3")
const num1 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
export const tankShare = (x100) => (x100 % 100 === 0 ? num.format(x100 / 100) : `≈${num1.format(x100 / 100)}`);
export const isSplit = (x100) => x100 % 100 !== 0;

// How a customer reads in every select: code, name, village and phone, so two people with one name
// in one village can still be told apart (typing a phone or village finds them too)
export const customerLabel = (c) => [`${c.code} · ${c.name}`, c.village, c.phone].filter(Boolean).join(' · ');

export function todayISO(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(date);
}

// Text the system wrote (expense descriptions): ISO dates read as DD/MM/YYYY, "a..b" as "a – b", 2026-11 as 11/2026
export const readableDates = (s) => (s || '')
  .replace(/(\d{4})-(\d{2})-(\d{2})/g, '$3/$2/$1')
  .replace(/\b(\d{4})-(\d{2})\b/g, '$2/$1')
  .replace(/(\d{2}\/\d{2}\/\d{4})\.\.(\d{2}\/\d{2}\/\d{4})/g, '$1 – $2');

// Hour of the day in Laos (0-23)
export const laoHour = (date = new Date()) => Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(date));

export function monthISO(date = new Date()) {
  return todayISO(date).slice(0, 7);
}

// YYYY-MM-DD -> DD/MM/YYYY (the order used in the shop's logbook)
export function shortDate(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

// Server DATETIME strings are already Vientiane time ("2026-11-06 08:30:00")
export function shortDateTime(value) {
  if (!value) return '';
  const s = String(value).replace('T', ' ');
  return `${shortDate(s.slice(0, 10))} ${s.slice(11, 16)}`;
}

export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Datetime-local input value for "now" in Vientiane
export function nowLocalInput(date = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date)
    .reduce((acc, x) => ({ ...acc, [x.type]: x.value }), {});
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// Label of a field that must be filled
export const req = (label) => `${label} *`;

// A ?date=YYYY-MM-DD from a link (the dashboard cards), or null
export const dayFromQuery = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

// Display only: Lao numbers in groups (020 5555 1234, 021 123 456, +856 20 5555 1234); anything else as typed
export function phoneText(v) {
  if (!v) return '';
  const d = String(v).replace(/\D/g, '');
  if (/^85620\d{8}$/.test(d)) return `+856 20 ${d.slice(5, 9)} ${d.slice(9)}`;
  if (/^020\d{8}$/.test(d)) return `020 ${d.slice(3, 7)} ${d.slice(7)}`;
  if (/^20\d{8}$/.test(d)) return `020 ${d.slice(2, 6)} ${d.slice(6)}`;
  if (/^0\d{8}$/.test(d)) return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
  return String(v);
}
