import { createI18n } from 'vue-i18n';
import lo from './lo.js';
import th from './th.js';
import en from './en.js';

const LOCALES = ['lo', 'th', 'en'];

function savedLocale() {
  try {
    const v = localStorage.getItem('locale');
    return LOCALES.includes(v) ? v : 'lo';
  } catch {
    return 'lo';
  }
}

export const i18n = createI18n({
  legacy: false,
  locale: savedLocale(),
  fallbackLocale: 'lo',
  messages: { lo, th, en },
});

export function setLocale(locale) {
  if (!LOCALES.includes(locale)) return;
  i18n.global.locale.value = locale;
  document.documentElement.lang = locale;
  try {
    localStorage.setItem('locale', locale);
  } catch {
    /* private mode: keep the choice for this tab only */
  }
}

export { LOCALES };
