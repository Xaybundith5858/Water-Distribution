import { reactive, ref, watch } from 'vue';
import { api } from '@/api/http';
import { useApiError } from './useApiError';

// Paged list from a GET endpoint returning { data, total }. Filters are a reactive object;
// empty values are left out of the query. Changing a filter goes back to page 1.
export function useList(path, initialFilters = {}, { limit = 50 } = {}) {
  const filters = reactive({ ...initialFilters });
  const rows = ref([]);
  const total = ref(0);
  const page = ref(1);
  const loading = ref(false);
  const error = ref('');
  const toMessage = useApiError();
  let seq = 0;

  async function load() {
    const mine = ++seq;
    loading.value = true;
    error.value = '';
    const params = new URLSearchParams({ page: page.value, limit });
    for (const [k, v] of Object.entries(filters)) if (v !== null && v !== undefined && v !== '') params.set(k, v);
    try {
      const res = await api(`${typeof path === 'function' ? path() : path}?${params}`);
      if (mine !== seq) return;
      rows.value = res.data;
      total.value = res.total ?? res.data.length;
    } catch (err) {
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
