<template>
  <div>
    <PageHeader :title="t('nav.reports')" :subtitle="t('reports.subtitle')" />
    <v-card>
      <v-tabs v-model="tab" color="primary" density="comfortable" class="px-2 no-print" show-arrows>
        <v-tab value="sales">{{ t('reports.tabSales') }}</v-tab>
        <v-tab value="receivables">{{ t('reports.tabReceivables') }}</v-tab>
        <v-tab value="statement">{{ t('reports.tabStatement') }}</v-tab>
        <v-tab value="tanks">{{ t('reports.tabTanks') }}</v-tab>
        <v-tab v-if="auth.can('reports.profit')" value="profit">{{ t('reports.tabProfit') }}</v-tab>
      </v-tabs>
      <v-divider class="no-print" />
      <SalesSummaryTab v-if="tab === 'sales'" />
      <ReceivablesTab v-else-if="tab === 'receivables'" @statement="openStatement" />
      <AgentStatementTab v-else-if="tab === 'statement'" :initial-customer="statementFor" />
      <TanksTab v-else-if="tab === 'tanks'" />
      <ProfitTab v-else-if="tab === 'profit'" />
    </v-card>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/PageHeader.vue';
import SalesSummaryTab from '@/components/reports/SalesSummaryTab.vue';
import ReceivablesTab from '@/components/reports/ReceivablesTab.vue';
import AgentStatementTab from '@/components/reports/AgentStatementTab.vue';
import ProfitTab from '@/components/reports/ProfitTab.vue';
import TanksTab from '@/components/reports/TanksTab.vue';

const { t } = useI18n();
const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const TABS = ['sales', 'receivables', 'statement', 'tanks', 'profit'];
const allowed = (x) => TABS.includes(x) && (x !== 'profit' || auth.can('reports.profit'));
const tab = ref(allowed(route.query.tab) ? route.query.tab : 'sales');
const statementFor = ref(route.query.customer ? Number(route.query.customer) : null);

watch(tab, (x) => router.replace({ query: { ...route.query, tab: x } }), { immediate: route.query.tab !== tab.value });

function openStatement(customerId) {
  statementFor.value = customerId;
  tab.value = 'statement';
}
</script>
