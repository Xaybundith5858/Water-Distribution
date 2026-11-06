import { ref } from 'vue';
import { api } from '@/api/http';

// Active reference lists for selects. Cached per session; call refresh() after editing master data.
const cache = {};

async function fetchAll(entity, extra = '') {
  const res = await api(`/master/${entity}?limit=200${extra}`);
  return res.data;
}

export function useLookup(entity, extra = '') {
  const key = `${entity}${extra}`;
  const items = ref(cache[key] || []);
  const loading = ref(false);
  const error = ref(null);

  async function refresh() {
    loading.value = true;
    error.value = null;
    try {
      cache[key] = await fetchAll(entity, extra);
      items.value = cache[key];
    } catch (err) {
      error.value = err;
    } finally {
      loading.value = false;
    }
  }
  if (!cache[key]) refresh();
  return { items, loading, error, refresh };
}

export function clearLookups() {
  for (const k of Object.keys(cache)) delete cache[k];
}
