<template>
  <div>
    <RangeBar v-model="range" />
    <ErrorState v-if="error" :message="error" @retry="load()" />
    <div v-else-if="!data" class="r-kpis"><v-skeleton-loader v-for="i in 3" :key="i" type="article" class="r-skel" /></div>
    <ReportSection v-else-if="!data.bills && !data.expenses"><EmptyState icon="mdi-finance" :title="t('reports.noProfit')" /></ReportSection>
    <template v-else>
      <div class="r-kpis">
        <KpiCard :label="t('reports.revenue')" :value="kip(data.revenue)" :unit="t('common.kip')" :icon="ICON.sales">
          {{ t('reports.billsN', { n: qty(data.bills) }) }}
          <template v-if="cmp.revenue !== null"> · <span :class="cmp.revenue >= 0 ? 'up' : 'down'">{{ cmp.revenue >= 0 ? '▲' : '▼' }} {{ Math.abs(cmp.revenue) }}%</span></template>
        </KpiCard>
        <KpiCard :label="t('reports.expenses')" :value="kip(data.expenses)" :unit="t('common.kip')" :icon="ICON.expense" tone="warning" :empty="!data.expenses">
          {{ t('reports.itemsN', { n: qty(expenseCount) }) }}
          <template v-if="cmp.expenses !== null"> · <span :class="cmp.expenses <= 0 ? 'up' : 'down'">{{ cmp.expenses >= 0 ? '▲' : '▼' }} {{ Math.abs(cmp.expenses) }}%</span></template>
        </KpiCard>
        <KpiCard :label="t('reports.profit')" :value="kip(data.profit)" :unit="t('common.kip')" :icon="ICON.profit" :tone="data.profit < 0 ? 'error' : 'success'" :alert="data.profit < 0">
          <template v-if="before">{{ t('reports.vsPrev', { range: rangeText(prev) }) }}: {{ kip(before.profit) }}</template>
        </KpiCard>
      </div>

      <v-alert v-if="data.wash_wages_earned" type="info" variant="tonal" density="compact" class="mb-4">
        {{ t('reports.washWagesNote', { n: kip(data.wash_wages_earned) }) }}
      </v-alert>

      <div v-if="data.categories.length" class="r-two">
        <ReportSection :title="t('reports.expensesByCategory')">
          <v-table v-card-table density="compact">
            <thead><tr><th>{{ t('expenses.category') }}</th><th class="num">{{ t('reports.items') }}</th><th class="num">{{ t('common.amount') }}</th></tr></thead>
            <tbody>
              <tr v-for="c in data.categories" :key="c.category_id">
                <td>{{ c.name }}</td>
                <td class="num">{{ qty(c.count) }}</td>
                <td class="num">{{ kip(c.amount) }}</td>
              </tr>
            </tbody>
            <tfoot><tr><td>{{ t('common.total') }}</td><td class="num">{{ qty(expenseCount) }}</td><td class="num">{{ kip(data.expenses) }}</td></tr></tfoot>
          </v-table>
        </ReportSection>
        <ReportSection :title="t('reports.expenseShare')" pad>
          <ShareList :items="catBars" tone="warning" />
        </ReportSection>
      </div>
      <ReportSection v-else><p class="text-muted pa-4 ma-0">{{ t('reports.noExpenses') }}</p></ReportSection>
    </template>
  </div>
</template>

<script setup>
import ErrorState from '@/components/ErrorState.vue';
import { computed, reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import EmptyState from '@/components/EmptyState.vue';
import KpiCard from '@/components/KpiCard.vue';
import RangeBar from './RangeBar.vue';
import ReportSection from './ReportSection.vue';
import ShareList from './ShareList.vue';
import { presets } from './period';
import { useReport } from './useReport';
import { change, fullRange, previousRange, rangeText } from './reportTools';
import { kip, qty } from '@/utils/format';
import { ICON } from '@/utils/icons';

const { t } = useI18n();
const range = reactive({ ...presets().thisMonth });
const url = (r) => (r.from && r.to ? `/reports/profit?date_from=${r.from}&date_to=${r.to}` : null);
const { data, error, load } = useReport(() => url(range));
const prev = computed(() => (range.from && range.to ? previousRange(range) : { from: '', to: '' }));
const { data: before } = useReport(() => url(prev.value));
const cmp = computed(() => ({
  revenue: data.value && before.value ? change(data.value.revenue, before.value.revenue) : null,
  expenses: data.value && before.value ? change(data.value.expenses, before.value.expenses) : null,
}));
const expenseCount = computed(() => (data.value?.categories || []).reduce((s, c) => s + c.count, 0));
const catBars = computed(() => (data.value?.categories || []).map((c) => ({ key: c.category_id, label: c.name, value: c.amount, text: kip(c.amount) })));

defineExpose({
  printRange: computed(() => fullRange(range)),
  csv: () => ({
    name: `profit-${range.from}_${range.to}`,
    rows: [
      [t('expenses.category'), t('reports.items'), t('common.amount')],
      ...(data.value?.categories || []).map((c) => [c.name, c.count, c.amount]),
      [t('reports.revenue'), '', data.value?.revenue ?? ''],
      [t('reports.expenses'), '', data.value?.expenses ?? ''],
      [t('reports.profit'), '', data.value?.profit ?? ''],
    ],
  }),
});
</script>
