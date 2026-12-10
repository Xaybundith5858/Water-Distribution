<template>
  <div class="reports">
    <PageHeader :title="t('nav.reports')" :subtitle="t('reports.subtitle')">
      <v-btn variant="outlined" :prepend-icon="ICON.excel" :loading="xlsxBusy" class="no-print" @click="exportXlsx">{{ t('common.exportExcel') }}</v-btn>
      <v-btn variant="outlined" :prepend-icon="ICON.download" class="no-print" @click="exportCsv">{{ t('common.exportCsv') }}</v-btn>
      <v-tooltip :text="t('common.pdfHint')" location="bottom">
        <template #activator="{ props: tip }">
          <v-btn v-bind="tip" variant="outlined" :prepend-icon="ICON.pdf" class="no-print" @click="print">{{ t('common.exportPdf') }}</v-btn>
        </template>
      </v-tooltip>
      <v-btn variant="outlined" :prepend-icon="ICON.print" class="no-print" @click="print">{{ t('common.print') }}</v-btn>
    </PageHeader>

    <nav class="rnav no-print" role="tablist" :aria-label="t('nav.reports')" @keydown="onTabKeys">
      <button v-for="x in tabs" :key="x.key" type="button" role="tab" :aria-selected="tab === x.key" :tabindex="tab === x.key ? 0 : -1" :class="{ on: tab === x.key }" @click="tab = x.key">
        <v-icon :icon="x.icon" size="18" />
        <span>{{ t(x.label) }}</span>
      </button>
    </nav>
    <p class="rdesc no-print">{{ t(`reports.desc.${tab}`) }}</p>
    <p v-if="csvEmpty" class="rdesc text-warning no-print">{{ t('reports.nothingToExport') }}</p>

    <SalesSummaryTab v-if="tab === 'sales'" ref="current" />
    <ReceivablesTab v-else-if="tab === 'receivables'" ref="current" @statement="openStatement" />
    <AgentStatementTab v-else-if="tab === 'statement'" ref="current" :initial-customer="statementFor" />
    <TanksTab v-else-if="tab === 'tanks'" ref="current" />
    <ProfitTab v-else-if="tab === 'profit'" ref="current" />
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '@/stores/auth';
import { onTabKeys } from '@/utils/tabKeys';
import PageHeader from '@/components/PageHeader.vue';
import SalesSummaryTab from '@/components/reports/SalesSummaryTab.vue';
import ReceivablesTab from '@/components/reports/ReceivablesTab.vue';
import AgentStatementTab from '@/components/reports/AgentStatementTab.vue';
import ProfitTab from '@/components/reports/ProfitTab.vue';
import TanksTab from '@/components/reports/TanksTab.vue';
import { downloadCsv } from '@/components/reports/reportTools';
import { downloadXlsx } from '@/utils/excel';
import { ICON } from '@/utils/icons';

const { t } = useI18n();
const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const ALL = [
  { key: 'sales', label: 'reports.tabSales', icon: ICON.sales },
  { key: 'receivables', label: 'reports.tabReceivables', icon: ICON.receivables },
  { key: 'statement', label: 'reports.tabStatement', icon: ICON.statement },
  { key: 'tanks', label: 'reports.tabTanks', icon: ICON.tanks },
  { key: 'profit', label: 'reports.tabProfit', icon: ICON.profit },
];
const allowed = (x) => ALL.some((a) => a.key === x) && (x !== 'profit' || auth.can('reports.profit'));
const tabs = computed(() => ALL.filter((x) => allowed(x.key)));
const tab = ref(allowed(route.query.tab) ? route.query.tab : 'sales');
const statementFor = ref(route.query.customer ? Number(route.query.customer) : null);
const current = ref(null);
const csvEmpty = ref(false);

watch(tab, (x) => {
  csvEmpty.value = false;
  router.replace({ query: { ...route.query, tab: x } });
}, { immediate: route.query.tab !== tab.value });

function openStatement(customerId) {
  statementFor.value = customerId;
  tab.value = 'statement';
}

// Each tab hands over what it shows now as rows; nothing is fetched again
function exportCsv() {
  const out = current.value?.csv?.();
  csvEmpty.value = !out || out.rows.length < 2;
  if (!csvEmpty.value) downloadCsv(out.name, out.rows);
}
// Same rows as the CSV, as an Excel sheet named after the tab
const xlsxBusy = ref(false);
async function exportXlsx() {
  const out = current.value?.csv?.();
  csvEmpty.value = !out || out.rows.length < 2;
  if (csvEmpty.value) return;
  xlsxBusy.value = true;
  try {
    await downloadXlsx(out.name, [{ name: t(ALL.find((x) => x.key === tab.value).label), rows: out.rows }]);
  } finally {
    xlsxBusy.value = false;
  }
}
const print = () => window.print();
</script>

<style scoped>
.rnav {
  display: flex;
  gap: var(--sp-1);
  padding: var(--sp-1);
  background: var(--c-surface);
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
  overflow-x: auto;
}
.rnav button {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  padding: var(--sp-2) var(--sp-4);
  border-radius: var(--r-sm);
  font: inherit;
  font-size: var(--fs-md);
  color: var(--c-text-muted);
  white-space: nowrap;
  cursor: pointer;
  background: none;
  border: 0;
}
.rnav button:hover:not(.on) {
  background: var(--c-hover);
  color: var(--c-text);
}
.rnav button.on {
  background: var(--c-primary-soft);
  color: var(--c-primary);
  font-weight: 600;
}
.rnav button:focus-visible {
  outline: 2px solid var(--c-primary);
  outline-offset: -2px;
}
/* Phones: export / print buttons get a full finger-size target */
@media (max-width: 599px) {
  :deep(.ph-actions .v-btn) {
    min-height: 44px;
  }
}
/* Phones: all five reports visible as a 2-column grid instead of a row that scrolls sideways */
@media (max-width: 599px) {
  .rnav {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    overflow: visible;
  }
  .rnav button {
    min-height: 44px;
    padding: var(--sp-2) var(--sp-3);
    white-space: normal;
    text-align: left;
    line-height: 1.4;
  }
}
.rdesc {
  margin: var(--sp-3) var(--sp-1) var(--sp-4);
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
}
</style>
