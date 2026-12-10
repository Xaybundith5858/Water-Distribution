import { VuetifyDateAdapter } from 'vuetify/date/adapters/vuetify';
import { LO_DAYS as DAYS, LO_MONTHS as MONTHS } from '@/utils/date';

// Chromium ships no Lao date names (Intl 'lo-LA' gives "December 2026"), so the calendar
// and MonthField get them from here when the screen language is Lao. Other languages use Intl.
const DAYS_NARROW = ['ອາ', 'ຈ', 'ອ', 'ພ', 'ພຫ', 'ສຸ', 'ສ'];

export class LaoDateAdapter extends VuetifyDateAdapter {
  isLao() {
    return String(this.locale || '').startsWith('lo');
  }

  format(value, formatString) {
    if (!this.isLao()) return super.format(value, formatString);
    const d = this.date(value) ?? new Date();
    const m = MONTHS[d.getMonth()];
    switch (formatString) {
      case 'month':
      case 'monthShort':
        return m;
      case 'monthAndYear':
        return `${m} ${d.getFullYear()}`;
      case 'fullDate':
      case 'normalDate':
        return `${d.getDate()} ${m} ${d.getFullYear()}`;
      case 'fullDateWithWeekday':
      case 'normalDateWithWeekday':
        return `${DAYS[d.getDay()]} ${d.getDate()} ${m} ${d.getFullYear()}`;
      default:
        return super.format(value, formatString);
    }
  }

  getWeekdays(firstDayOfWeek, weekdayFormat) {
    if (!this.isLao()) return super.getWeekdays(firstDayOfWeek, weekdayFormat);
    const first = Number(firstDayOfWeek ?? 0);
    const names = weekdayFormat === 'long' ? DAYS : DAYS_NARROW;
    return Array.from({ length: 7 }, (_, i) => names[(first + i) % 7]);
  }
}
