import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useNotifyStore } from '@/stores/notify';

// One way for every form to say what is missing.
// rules() returns { field: problem } where problem is falsy (fine), a key under `check.` ('required', 'positive'...),
// a full i18n key ('sales.noItems'), { key, params } or { text } (already translated).
// Fields stay quiet until the first Save; after that they update as the user types.
// Save stays clickable: submit(fn) runs fn when all is well, otherwise marks the fields red,
// scrolls to the first one, focuses it and says how many are left.
export function useFormCheck(rules) {
  const { t } = useI18n();
  const notify = useNotifyStore();
  const tried = ref(false);
  // Field problems the server found (e.g. a duplicate code); cleared on the next Save
  const server = ref({});
  const problems = computed(() => Object.entries(rules()).filter(([, v]) => v));
  const ok = computed(() => problems.value.length === 0);
  // The "N fields left" message goes away by itself once every field is filled
  let note = '';
  // (watched only after the first Save, so rules() never runs while the form's own refs are still being set up)
  watch(() => tried.value && ok.value, (now) => {
    if (now && note && notify.show && notify.text === note) notify.show = false;
    if (now) note = '';
  });
  // ...and counts down while the user fills them in ("3 fields" -> "1 field"), so it never shows a stale number
  watch(() => (tried.value && note ? problems.value.length : -1), (n, before) => {
    if (n <= 0 || n === before || !notify.show || notify.text !== note) return;
    note = t('check.summary', { n });
    notify.text = note;
  });

  const text = (v) => {
    if (typeof v === 'string') return t(v.includes('.') ? v : `check.${v}`);
    if (v.text) return v.text;
    return t(v.key.includes('.') ? v.key : `check.${v.key}`, v.params || {});
  };
  // `always`: a message shown even before Save (e.g. not enough money in the account).
  // A wrongly typed value (-3, 2.5, letters in a phone) shows at once; a missing one waits for Save.
  const msg = (field, always) => {
    const out = [];
    if (server.value[field]) out.push(text(server.value[field]));
    const v = problems.value.find(([k]) => k === field)?.[1];
    if (v && (tried.value || INSTANT.has(typeof v === 'string' ? v : v.key))) out.push(text(v));
    if (always && !out.includes(always)) out.push(always);
    return out;
  };

  async function submit(fn) {
    tried.value = true;
    server.value = {};
    if (ok.value) return fn();
    await nextTick();
    // The form sits in the topmost dialog that has a red field (an open dropdown menu is skipped)
    const overlays = [...document.querySelectorAll('.v-overlay--active .v-overlay__content')].reverse();
    const el = overlays.map((o) => o.querySelector('.v-input--error')).find(Boolean) || document.querySelector('.v-input--error');
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.querySelector('input, textarea')?.focus({ preventScroll: true });
    }
    const n = problems.value.length;
    note = n === 1 && !el ? text(problems.value[0][1]) : t('check.summary', { n });
    notify.error(note);
    return undefined;
  }

  // Turn an API error into red fields where it names them; returns true when it did
  function fromServer(err) {
    if (err?.code === 'DUPLICATE' && Array.isArray(err.details) && err.details.length) {
      server.value = Object.fromEntries(err.details.map((f) => [f, 'duplicate']));
      return true;
    }
    return false;
  }

  const reset = () => { tried.value = false; server.value = {}; };
  return { ok, tried, msg, submit, reset, fromServer };
}

// Problems about what was typed, not what is missing: shown while typing
const INSTANT = new Set(['integer', 'positive', 'min', 'max', 'phone', 'number', 'range', 'percent', 'notZero', 'partLess', 'totalMax', 'plantOver', 'ownerTwice']);

// Common checks, so every form words them the same way
export const need = (v) => (v === null || v === undefined || String(v).trim() === '' ? 'required' : false);
// A whole number above zero (kip, tanks); `min` 0 allows zero; `max` caps it (default: safe for the database)
export const wholeNumber = (v, { min = 1, max = Number.MAX_SAFE_INTEGER, required = true } = {}) => {
  if (v === null || v === undefined || String(v).trim() === '') return required ? 'required' : false;
  const n = Number(v);
  if (!Number.isInteger(n)) return 'integer';
  if (n < min) return min === 1 ? 'positive' : { key: 'min', params: { n: min } };
  if (n > max) return { key: 'max', params: { n: max.toLocaleString('en-US') } };
  return false;
};
// Part of a bill: a whole number above zero and below the total (all of it is "pay in full")
export const partPay = (v, total) => wholeNumber(v) || (Number(v) >= total && { key: 'partLess', params: { n: Number(total).toLocaleString('en-US') } });
// Optional phone: blank is fine; otherwise digits with spaces + - ( ) . and 6-15 digits
export const phoneNumber = (v) => {
  if (v === null || v === undefined || String(v).trim() === '') return false;
  const s = String(v);
  const digits = s.replace(/\D/g, '').length;
  return /[^\d\s+\-().]/.test(s) || digits < 6 || digits > 15 ? 'phone' : false;
};
// Optional number inside a range (map coordinates); blank is fine
export const numberIn = (v, a, b) => {
  if (v === null || v === undefined || String(v).trim() === '') return false;
  const n = Number(v);
  if (!Number.isFinite(n)) return 'number';
  return n < a || n > b ? { key: 'range', params: { a, b } } : false;
};
