import { reactive, ref, watch } from 'vue';
import { api } from '@/api/http';
import { useApiError } from './useApiError';

// The last page each URL returned in this session. Going back to a page shows it at once while the
// fresh copy loads, instead of an empty table flashing first. Cleared on logout (stores/auth.js).
const memory = new Map();
const MEMORY_MAX = 40;
// The same idea for pages that are not a plain list (the dashboard): key -> last values shown
export const pageMemory = new Map();
export function clearListMemory() {
  memory.clear();
  pageMemory.clear();
}

// Paged list from a GET endpoint returning { data, total }. Filters are a reactive object;
// empty values are left out of the query. Changing a filter goes back to page 1.
export function useList(path, initialFilters = {}, { limit = 50 } = {}) {
  const filters = reactive({ ...initialFilters });
  const rows = ref([]);
  const total = ref(0);
  const page = ref(1);
  // Every list loads as soon as it is shown, so it starts as loading: no "no data" flash before the first call
  const loading = ref(true);
  const error = ref('');
  const toMessage = useApiError();
  let seq = 0;

  async function load() {
    const mine = ++seq;
    error.value = '';
    const params = new URLSearchParams({ page: page.value, limit });
    for (const [k, v] of Object.entries(filters)) if (v !== null && v !== undefined && v !== '') params.set(k, v);
    const url = `${typeof path === 'function' ? path() : path}?${params}`;
    const seen = memory.get(url);
    // Seen before: show it and refresh quietly. New: show the loading row until it arrives
    if (seen) {
      rows.value = seen.rows;
      total.value = seen.total;
    }
    loading.value = !seen;
    try {
      const res = await api(url);
      if (mine !== seq) return;
      rows.value = res.data;
      total.value = res.total ?? res.data.length;
      memory.delete(url);
      memory.set(url, { rows: rows.value, total: total.value });
      if (memory.size > MEMORY_MAX) memory.delete(memory.keys().next().value);
    } catch (err) {
      memory.delete(url);
      if (mine !== seq) return;
      rows.value = [];
      total.value = 0;
      error.value = toMessage(err);
    } finally {
      if (mine === seq) loading.value = false;
    }
  }

  watch(filters, () => {
    if (page.value !== 1) page.value = 1;
    else load();
  }, { deep: true });
  watch(page, load);

  return { filters, rows, total, page, limit, loading, error, load };
}
