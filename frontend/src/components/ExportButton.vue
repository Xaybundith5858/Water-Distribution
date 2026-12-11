<template>
  <!-- a phone header has room for the main button only: Excel shrinks to a short labelled button -->
  <v-btn variant="outlined" :prepend-icon="ICON.excel" :loading="busy" :aria-label="t('common.exportExcel')" @click="run">{{ xs ? 'Excel' : t('common.exportExcel') }}</v-btn>
</template>

<script setup>
// Downloads every row of a list with the filters on screen (all pages, not just the one shown) as .xlsx.
// columns: [{ title, value: (row) => cell }]; amounts stay whole numbers so Excel can add them up.
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDisplay } from 'vuetify';
import { api } from '@/api/http';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { downloadXlsx } from '@/utils/excel';
import { todayISO } from '@/utils/format';
import { ICON } from '@/utils/icons';

const props = defineProps({
  path: { type: [String, Function], required: true },
  filters: { type: Object, default: () => ({}) },
  name: { type: String, required: true },
  columns: { type: Array, required: true },
});
const { t } = useI18n();
const { xs } = useDisplay();
const notify = useNotifyStore();
const toMessage = useApiError();
const busy = ref(false);

const PAGE = 200;
const MAX_ROWS = 20000;

async function fetchAll() {
  const base = typeof props.path === 'function' ? props.path() : props.path;
  const out = [];
  for (let page = 1; out.length < MAX_ROWS; page += 1) {
    const params = new URLSearchParams({ page, limit: PAGE });
    for (const [k, v] of Object.entries(props.filters)) if (v !== null && v !== undefined && v !== '') params.set(k, v);
    const res = await api(`${base}?${params}`);
    out.push(...res.data);
    if (!res.data.length || out.length >= (res.total ?? out.length)) break;
  }
  return out;
}

async function run() {
  busy.value = true;
  try {
    const rows = await fetchAll();
    if (!rows.length) {
      notify.error(t('common.nothingToExport'));
      return;
    }
    await downloadXlsx(`${props.name}-${todayISO()}`, [{
      name: props.name,
      rows: [props.columns.map((c) => c.title), ...rows.map((r) => props.columns.map((c) => c.value(r) ?? null))],
    }]);
  } catch (err) {
    notify.error(toMessage(err));
  } finally {
    busy.value = false;
  }
}
</script>
