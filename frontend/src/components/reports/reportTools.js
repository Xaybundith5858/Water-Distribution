import { computed, ref } from 'vue';
import { addDays, shortDate } from '@/utils/format';

// The period of the same length right before [from, to], for "compared with" figures
export function previousRange({ from, to }) {
  const days = Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000);
  const prevTo = addDays(from, -1);
  return { from: addDays(prevTo, -days), to: prevTo };
}

// Change against the previous period: null when there is nothing to compare with
export function change(now, before) {
  if (!Number.isInteger(now) || !Number.isInteger(before) || before <= 0) return null;
  return Math.round(((now - before) * 100) / before);
}
export const rangeText = (r) => `${shortDate(r.from).slice(0, 5)}–${shortDate(r.to)}`;
// printed under a report's name: the full dates of the range
export const fullRange = (r) => (r.from && r.to ? `${shortDate(r.from)} – ${shortDate(r.to)}` : '');

// Click-to-sort for a report table. Rows stay in API order until a header is clicked.
export function useSort(rows) {
  const key = ref(null);
  const desc = ref(true);
  const sorted = computed(() => {
    const list = rows.value || [];
    if (!key.value) return list;
    const k = key.value;
    return [...list].sort((a, b) => {
      const x = a[k] ?? 0;
      const y = b[k] ?? 0;
      const r = typeof x === 'string' ? x.localeCompare(y) : x - y;
      return desc.value ? -r : r;
    });
  });
  function by(k) {
    if (key.value === k) desc.value = !desc.value;
    else {
      key.value = k;
      desc.value = true;
    }
  }
  const icon = (k) => (key.value === k ? (desc.value ? 'mdi-arrow-down' : 'mdi-arrow-up') : '');
  return { sorted, by, icon, key, desc };
}

// Long tables show the first rows until "show all"
// While printing every row is shown: paper has no "show all" button, so a cut list would drop rows unseen.
// Set by the print button (before window.print) and by the browser's own print (Ctrl+P).
export const printing = ref(false);
if (typeof window !== 'undefined') {
  window.addEventListener('beforeprint', () => { printing.value = true; });
  window.addEventListener('afterprint', () => { printing.value = false; });
}

export function useLimit(rows, size = 10) {
  const all = ref(false);
  const shown = computed(() => (all.value || printing.value ? rows.value : rows.value.slice(0, size)));
  const more = computed(() => rows.value.length > size);
  const rowsCount = computed(() => rows.value.length); // a total row under a cut list says it counts all of them
  return { shown, all, more, rowsCount };
}

// CSV with a BOM so Excel opens Lao and Thai text correctly
export function downloadCsv(name, rows) {
  const cell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = rows.map((r) => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
