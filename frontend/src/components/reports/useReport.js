import { ref, watch } from 'vue';
import { api } from '@/api/http';
import { useApiError } from '@/composables/useApiError';

// Loads a report whenever its URL changes; a slower older response never overwrites a newer one
export function useReport(buildUrl) {
  const toMessage = useApiError();
  const data = ref(null);
  const error = ref('');
  const loading = ref(false);
  let seq = 0;

  async function load() {
    const url = buildUrl();
    if (!url) return;
    const mine = ++seq;
    loading.value = true;
    error.value = '';
    try {
      const res = await api(url);
      if (mine === seq) data.value = res;
    } catch (err) {
      if (mine === seq) {
        data.value = null;
        error.value = toMessage(err);
      }
    } finally {
      if (mine === seq) loading.value = false;
    }
  }
  watch(buildUrl, load, { immediate: true });
  return { data, error, loading, load };
}
