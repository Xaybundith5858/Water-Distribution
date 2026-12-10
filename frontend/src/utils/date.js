// Chromium ships no Lao locale data (Intl 'lo' falls back to English), so Lao names are written out here.
const TZ = 'Asia/Vientiane';
export const LO_DAYS = ['ວັນອາທິດ', 'ວັນຈັນ', 'ວັນອັງຄານ', 'ວັນພຸດ', 'ວັນພະຫັດ', 'ວັນສຸກ', 'ວັນເສົາ'];
export const LO_MONTHS = ['ມັງກອນ', 'ກຸມພາ', 'ມີນາ', 'ເມສາ', 'ພຶດສະພາ', 'ມິຖຸນາ', 'ກໍລະກົດ', 'ສິງຫາ', 'ກັນຍາ', 'ຕຸລາ', 'ພະຈິກ', 'ທັນວາ'];

function partsInVientiane(date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' })
    .formatToParts(date)
    .reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), weekday };
}

// Month name for MonthField and the calendar: Lao from the list, Thai on the Gregorian year (Intl 'th' gives 2569)
export function formatMonth(year, month, locale, style = 'long') {
  if (locale === 'lo') return style === 'long' ? `${LO_MONTHS[month - 1]} ${year}` : LO_MONTHS[month - 1];
  const tag = locale === 'th' ? 'th-TH-u-ca-gregory' : 'en-GB';
  const opts = style === 'long' ? { month: 'long', year: 'numeric' } : { month: 'short' };
  return new Intl.DateTimeFormat(tag, opts).format(new Date(year, month - 1, 1));
}

export function formatLongDate(date, locale) {
  if (locale === 'lo') {
    const p = partsInVientiane(date);
    return `${LO_DAYS[p.weekday]} ${p.day} ${LO_MONTHS[p.month - 1]} ${p.year}`;
  }
  const tag = locale === 'th' ? 'th-TH-u-ca-gregory' : 'en-GB';
  return new Intl.DateTimeFormat(tag, { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}
