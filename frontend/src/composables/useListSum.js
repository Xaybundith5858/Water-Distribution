import { ref, watch } from 'vue';
import { api } from '@/api/http';

// Totals for every row a list's filters match, not just the page shown. Reads the same GET endpoint
// the table uses, in pages of 200 (as the Excel export does), each time the table gets new rows
// (filters changed, page turned, reloaded after a save). summarize(rows) returns the figures;
// above 2,000 rows, or on an error, the result is null and the strip is left out.
export function useListSum(list, path, summarize) {
  const sum = ref(null);
  let seq = 0;
  async function load() {
    const mine = ++seq;
    try {
      const rows = [];
      for (let page = 1; ; page += 1) {
        const params = new URLSearchParams({ page, limit: 200 });
        for (const [k, v] of Object.entries(list.filters)) if (v !== null && v !== undefined && v !== '') params.set(k, v);
        const res = await api(`${typeof path === 'function' ? path() : path}?${params}`);
        rows.push(...res.data);
        if (!res.data.length || rows.length >= res.total) break;
        if (page >= 10) throw new Error('too many rows');
      }
      if (mine === seq) sum.value = summarize(rows);
    } catch {
      if (mine === seq) sum.value = null;
    }
  }
  watch(() => list.rows.value, load);
  return sum;
}
