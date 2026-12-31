<template>
  <div class="reports">
    <PageHeader :title="t('nav.reports')" :subtitle="t('reports.subtitle')">
      <v-menu location="bottom end">
        <template #activator="{ props: menu }">
          <v-btn v-bind="menu" variant="outlined" :prepend-icon="ICON.download" append-icon="mdi-menu-down" :loading="xlsxBusy" class="no-print">{{ t('common.export') }}</v-btn>
        </template>
        <v-list density="comfortable" min-width="220">
          <v-list-item :prepend-icon="ICON.excel" :title="t('common.exportExcel')" @click="exportXlsx" />
          <v-list-item :prepend-icon="ICON.download" :title="t('common.exportCsv')" @click="exportCsv" />
          <v-list-item :prepend-icon="ICON.pdf" :title="t('common.exportPdf')" :subtitle="t('common.pdfHint')" @click="print" />
        </v-list>
      </v-menu>
      <v-btn variant="outlined" :prepend-icon="ICON.print" class="no-print" @click="print">{{ t('common.print') }}</v-btn>
    </PageHeader>

    <v-card class="rnav no-print">
      <AppTabs v-model="tab" :label="t('nav.reports')" :items="tabs.map((x) => ({ value: x.key, title: t(x.label), icon: x.icon }))" />
    </v-card>
    <p class="rdesc no-print">{{ t(`reports.desc.${tab}`) }}</p>
    <v-alert v-if="companyError" type="warning" density="compact" class="mb-3 no-print">{{ companyError }}</v-alert>
    <p v-if="csvEmpty" class="rdesc text-warning no-print">{{ t('reports.nothingToExport') }}</p>

    <!-- on paper only: whose report, which report and for which days -->
    <div class="print-only rp-head">
      <div class="rp-company">{{ company?.name }}</div>
      <!-- the agent keeps the statement: it carries the shop's address and phone -->
      <div v-if="tab === 'statement' && contact" class="rp-sub">{{ contact }}</div>
      <div class="rp-title">{{ current?.printTitle || t(ALL.find((x) => x.key === tab).label) }}</div>
      <div class="rp-sub">{{ [current?.printRange, t('reports.printedAt', { at: printedAt })].filter(Boolean).join(' · ') }}</div>
    </div>

    <SalesSummaryTab v-if="tab === 'sales'" ref="current" />
    <ReceivablesTab v-else-if="tab === 'receivables'" ref="current" @statement="openStatement" />
    <AgentStatementTab v-else-if="tab === 'statement'" ref="current" :initial-customer="statementFor" />
    <TanksTab v-else-if="tab === 'tanks'" ref="current" />
    <ProfitTab v-else-if="tab === 'profit'" ref="current" />
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/PageHeader.vue';
import AppTabs from '@/components/AppTabs.vue';
import SalesSummaryTab from '@/components/reports/SalesSummaryTab.vue';
import ReceivablesTab from '@/components/reports/ReceivablesTab.vue';
import AgentStatementTab from '@/components/reports/AgentStatementTab.vue';
import ProfitTab from '@/components/reports/ProfitTab.vue';
import TanksTab from '@/components/reports/TanksTab.vue';
import { downloadCsv, printing } from '@/components/reports/reportTools';
import { downloadXlsx } from '@/utils/excel';
import { ICON } from '@/utils/icons';
import { api } from '@/api/http';
import { useApiError } from '@/composables/useApiError';
import { nowLocalInput, shortDateTime } from '@/utils/format';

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
// every row on paper first (lists cut at 10 open up), then the print window
async function print() {
  printing.value = true;
  stamp();
  await nextTick();
  window.print();
}
// the printed head: shop name and when it was printed (Ctrl+P too)
const company = ref(null);
const companyError = ref(''); // a print would lack the shop's name: say so
const toMessage = useApiError();
api('/company').then((c) => (company.value = c)).catch((err) => (companyError.value = toMessage(err)));
const contact = computed(() => [company.value?.address, company.value?.phone].filter(Boolean).join(' · '));
const printedAt = ref('');
const stamp = () => { printedAt.value = shortDateTime(nowLocalInput()); };
onMounted(() => { stamp(); window.addEventListener('beforeprint', stamp); });
onBeforeUnmount(() => window.removeEventListener('beforeprint', stamp));
</script>

<style scoped>
.rnav {
  overflow: hidden;
}
/* Phones: export / print buttons get a full finger-size target */
@media (max-width: 599px) {
  :deep(.ph-actions .v-btn) {
    min-height: 44px;
  }
}
.rp-head {
  margin-bottom: var(--sp-4);
}
.rp-company {
  font-weight: 600;
}
.rp-title {
  font-size: var(--fs-lg);
  font-weight: 600;
}
.rp-sub {
  font-size: var(--fs-sm);
}
.rdesc {
  margin: var(--sp-3) var(--sp-1) var(--sp-4);
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
}
</style>
