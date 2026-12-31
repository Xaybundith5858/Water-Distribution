<template>
  <div>
    <RangeBar v-model="range" />
    <ErrorState v-if="error" :message="error" @retry="load()" />
    <div v-else-if="!data" class="r-kpis"><v-skeleton-loader v-for="i in 4" :key="i" type="article" class="r-skel" /></div>
    <template v-else>
      <div class="r-kpis r-kpis-5">
        <KpiCard v-if="data.pool" :label="t('tankReport.atPlant')" :value="data.pool.owned ? qty(data.pool.at_plant) : ''" :unit="t('common.tanks')" :icon="ICON.stock" :tone="data.pool.low ? 'warning' : 'primary'" :empty="!data.pool.owned" :alert="data.pool.low">
          <template v-if="data.pool.owned">{{ t('tankReport.owned', { n: qty(data.pool.owned) }) }}<template v-if="data.pool.min_stock"> · <span :class="{ warn: data.pool.low }">{{ t(data.pool.low ? 'tankReport.belowMin' : 'tankReport.min', { n: qty(data.pool.min_stock) }) }}</span></template></template>
          <template v-else>{{ t('tankReport.notCounted') }}</template>
        </KpiCard>
        <KpiCard :label="t('tankReport.atCustomers')" :value="qty(data.totals.at_customers)" :unit="t('common.tanks')" :icon="ICON.customer" tone="info" :empty="!data.totals.at_customers">
          {{ t('tankReport.holders', { n: qty(data.totals.customers_holding) }) }}<template v-if="data.totals.deposit"> · {{ t('tankReport.depositHeld', { amount: kip(data.totals.deposit) }) }}</template>
        </KpiCard>
        <KpiCard :label="t('tankReport.onTrucks')" :value="qty(data.totals.on_trucks)" :unit="t('common.tanks')" :icon="ICON.delivery" tone="info" :empty="!data.totals.on_trucks">
          {{ t('tankReport.openRuns', { n: qty(data.totals.open_runs) }) }}
        </KpiCard>
        <KpiCard :label="t('tankReport.out')" :value="qty(data.totals.out)" :unit="t('common.tanks')" icon="mdi-arrow-top-right" :empty="!data.totals.out">{{ t('tankReport.inRange') }}</KpiCard>
        <KpiCard :label="t('tankReport.returned')" :value="qty(data.totals.returned)" :unit="t('common.tanks')" icon="mdi-arrow-bottom-left" tone="success" :empty="!data.totals.returned">{{ t('tankReport.inRange') }}</KpiCard>
      </div>

      <ReportSection v-if="!data.customers.length"><EmptyState icon="mdi-water-outline" :title="t('tankReport.empty')" /></ReportSection>
      <ReportSection v-else :title="t('reports.byCustomer')" :sub="t('reports.customersN', { n: qty(data.customers.length) })">
        <template #actions>
          <ShowAllButton v-if="lim.more.value" v-model="lim.all.value" :count="rows.length" />
          <v-text-field v-model="search" :placeholder="t('common.search')" prepend-inner-icon="mdi-magnify" density="compact" hide-details clearable class="search no-print" />
        </template>
        <v-table v-card-table density="compact">
          <thead>
            <tr>
              <th class="sortable" @click="srt.by('name')">{{ t('sales.customer') }} <v-icon :icon="srt.icon('name')" size="14" /></th>
              <th>{{ t('places.village') }}</th>
              <th class="num sortable" @click="srt.by('held')">{{ t('tankReport.held') }} <v-icon :icon="srt.icon('held')" size="14" /></th>
              <th class="num sortable" @click="srt.by('out')">{{ t('tankReport.out') }} <v-icon :icon="srt.icon('out')" size="14" /></th>
              <th class="num sortable" @click="srt.by('returned')">{{ t('tankReport.returned') }} <v-icon :icon="srt.icon('returned')" size="14" /></th>
              <th class="num sortable" @click="srt.by('net')">{{ t('tanks.heldChange') }} <v-icon :icon="srt.icon('net')" size="14" /></th>
              <th v-if="data.totals.adjusted" class="num">{{ t('tankReport.adjusted') }}</th>
              <th class="num sortable" @click="srt.by('deposit')">{{ t('tankReport.deposit') }} <v-icon :icon="srt.icon('deposit')" size="14" /></th>
              <th>{{ t('tankReport.last') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in lim.shown.value" :key="c.customer_id">
              <td>{{ c.name }}<span class="text-muted code">{{ c.code }}</span></td>
              <td class="text-muted nobr">{{ c.village || '' }}</td>
              <td class="num strong">{{ c.held ? qty(c.held) : '' }}</td>
              <td class="num">{{ c.out ? qty(c.out) : '' }}</td>
              <td class="num">{{ c.returned ? qty(c.returned) : '' }}</td>
              <td class="num" :class="{ more: c.net > 0 }">{{ c.net ? signed(c.net) : '' }}</td>
              <td v-if="data.totals.adjusted" class="num">{{ c.adjusted ? signed(c.adjusted) : '' }}</td>
              <td class="num">{{ c.deposit ? kip(c.deposit) : '' }}</td>
              <td class="text-muted">{{ c.last_day ? shortDate(c.last_day) : '' }}</td>
            </tr>
            <tr v-if="!rows.length"><td :colspan="data.totals.adjusted ? 9 : 8" class="text-muted">{{ t('tankReport.noMatch') }}</td></tr>
          </tbody>
          <tfoot>
            <tr>
              <td colspan="2">{{ lim.more.value && !lim.all.value ? t('reports.totalAll', { n: qty(lim.rowsCount.value) }) : t('common.total') }}</td>
              <td class="num">{{ qty(sum('held')) }}</td>
              <td class="num">{{ qty(sum('out')) }}</td>
              <td class="num">{{ qty(sum('returned')) }}</td>
              <td class="num">{{ sum('net') ? signed(sum('net')) : '' }}</td>
              <td v-if="data.totals.adjusted" class="num">{{ signed(sum('adjusted')) }}</td>
              <td class="num">{{ kip(sum('deposit')) }}</td>
              <td />
            </tr>
          </tfoot>
        </v-table>
      </ReportSection>
    </template>
  </div>
</template>

<script setup>
import ErrorState from '@/components/ErrorState.vue';
// Plant tanks: held by each customer now, on open runs now, out and back in the chosen range
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import EmptyState from '@/components/EmptyState.vue';
import KpiCard from '@/components/KpiCard.vue';
import ReportSection from './ReportSection.vue';
import ShowAllButton from './ShowAllButton.vue';
import { fullRange, useLimit, useSort } from './reportTools';
import { ICON } from '@/utils/icons';
import RangeBar from './RangeBar.vue';
import { presets } from './period';
import { useReport } from './useReport';
import { kip, qty, shortDate } from '@/utils/format';

const { t } = useI18n();
const range = reactive({ ...presets().thisMonth });
const search = ref('');
const { data, error, load } = useReport(() => (range.from && range.to ? `/reports/tanks?date_from=${range.from}&date_to=${range.to}` : null));

const rows = computed(() => {
  // net: tanks they keep more (+) or fewer (-) from the bills and returns of the range; hand-set counts stand apart
  const list = (data.value?.customers || []).map((c) => ({ ...c, net: c.out - c.returned }));
  const s = (search.value || '').trim().toLowerCase();
  return s ? list.filter((c) => [c.name, c.code, c.village].some((x) => x && x.toLowerCase().includes(s))) : list;
});
const srt = useSort(rows);
const lim = useLimit(srt.sorted);
const sum = (k) => rows.value.reduce((a, c) => a + c[k], 0);
const signed = (n) => (n > 0 ? `+${qty(n)}` : qty(n));

defineExpose({
  printRange: computed(() => fullRange(range)),
  csv: () => ({
    name: `tanks-${range.from}_${range.to}`,
    rows: [
      [t('sales.customer'), t('places.village'), t('tankReport.held'), t('tankReport.out'), t('tankReport.returned'), t('tanks.heldChange'), t('tankReport.adjusted'), t('tankReport.deposit'), t('tankReport.last')],
      ...rows.value.map((c) => [`${c.name} (${c.code})`, c.village || '', c.held, c.out, c.returned, c.net, c.adjusted, c.deposit, c.last_day || '']),
    ],
  }),
});
</script>

<style scoped>
.more {
  color: var(--c-warning);
  font-weight: 600;
}
.search {
  width: 220px;
}
@media (max-width: 600px) {
  .search {
    width: 150px;
  }
}
</style>
