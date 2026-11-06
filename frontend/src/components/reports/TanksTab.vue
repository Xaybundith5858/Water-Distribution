<template>
  <div>
    <RangeBar v-model="range">
      <v-text-field v-model="search" :label="t('common.search')" prepend-inner-icon="mdi-magnify" density="compact" hide-details clearable class="search" />
    </RangeBar>
    <div class="report-body">
      <v-alert v-if="error" type="error" density="compact">{{ error }}</v-alert>
      <v-skeleton-loader v-else-if="!data" type="table" />
      <template v-else>
        <div class="figures">
          <div v-if="data.pool" class="figure">
            <span>{{ t('tankReport.atPlant') }}</span>
            <template v-if="data.pool.owned">
              <span class="num big" :class="{ 'text-warning': data.pool.low }">{{ qty(data.pool.at_plant) }}</span>
              <span class="sub" :class="{ 'text-warning': data.pool.low }">{{ t('tankReport.owned', { n: qty(data.pool.owned) }) }}<template v-if="data.pool.min_stock"> · {{ t(data.pool.low ? 'tankReport.belowMin' : 'tankReport.min', { n: qty(data.pool.min_stock) }) }}</template></span>
            </template>
            <template v-else>
              <span class="num big text-muted">–</span>
              <span class="sub">{{ t('tankReport.notCounted') }}</span>
            </template>
          </div>
          <div class="figure">
            <span>{{ t('tankReport.atCustomers') }}</span>
            <span class="num big">{{ qty(data.totals.at_customers) }}</span>
            <span class="sub">{{ t('tankReport.holders', { n: qty(data.totals.customers_holding) }) }}<template v-if="data.totals.deposit"> · {{ t('tankReport.depositHeld', { amount: kip(data.totals.deposit) }) }}</template></span>
          </div>
          <div class="figure">
            <span>{{ t('tankReport.onTrucks') }}</span>
            <span class="num big">{{ qty(data.totals.on_trucks) }}</span>
            <span class="sub">{{ t('tankReport.openRuns', { n: qty(data.totals.open_runs) }) }}</span>
          </div>
          <div class="figure">
            <span>{{ t('tankReport.out') }}</span>
            <span class="num big">{{ qty(data.totals.out) }}</span>
            <span class="sub">{{ t('tankReport.inRange') }}</span>
          </div>
          <div class="figure">
            <span>{{ t('tankReport.returned') }}</span>
            <span class="num big">{{ qty(data.totals.returned) }}</span>
            <span class="sub">{{ t('tankReport.inRange') }}</span>
          </div>
        </div>

        <EmptyState v-if="!data.customers.length" icon="mdi-water-outline" :title="t('tankReport.empty')" />
        <template v-else>
          <div class="section-title">{{ t('reports.byCustomer') }}</div>
          <v-table density="compact">
            <thead>
              <tr>
                <th>{{ t('sales.customer') }}</th>
                <th>{{ t('places.village') }}</th>
                <th class="num">{{ t('tankReport.held') }}</th>
                <th class="num">{{ t('tankReport.out') }}</th>
                <th class="num">{{ t('tankReport.returned') }}</th>
                <th v-if="data.totals.adjusted" class="num">{{ t('tankReport.adjusted') }}</th>
                <th class="num">{{ t('tankReport.deposit') }}</th>
                <th>{{ t('tankReport.last') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in rows" :key="c.customer_id">
                <td>{{ c.name }}<span class="text-muted code">{{ c.code }}</span></td>
                <td class="text-muted">{{ c.village || '' }}</td>
                <td class="num strong">{{ c.held ? qty(c.held) : '' }}</td>
                <td class="num">{{ c.out ? qty(c.out) : '' }}</td>
                <td class="num">{{ c.returned ? qty(c.returned) : '' }}</td>
                <td v-if="data.totals.adjusted" class="num">{{ c.adjusted ? signed(c.adjusted) : '' }}</td>
                <td class="num">{{ c.deposit ? kip(c.deposit) : '' }}</td>
                <td class="text-muted">{{ c.last_day ? shortDate(c.last_day) : '' }}</td>
              </tr>
              <tr v-if="!rows.length"><td :colspan="data.totals.adjusted ? 8 : 7" class="text-muted">{{ t('tankReport.noMatch') }}</td></tr>
            </tbody>
            <tfoot>
              <tr>
                <td colspan="2">{{ t('common.total') }}</td>
                <td class="num">{{ qty(sum('held')) }}</td>
                <td class="num">{{ qty(sum('out')) }}</td>
                <td class="num">{{ qty(sum('returned')) }}</td>
                <td v-if="data.totals.adjusted" class="num">{{ signed(sum('adjusted')) }}</td>
                <td class="num">{{ kip(sum('deposit')) }}</td>
                <td />
              </tr>
            </tfoot>
          </v-table>
        </template>
      </template>
    </div>
  </div>
</template>

<script setup>
// Plant tanks: held by each customer now, on open runs now, out and back in the chosen range
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import EmptyState from '@/components/EmptyState.vue';
import RangeBar from './RangeBar.vue';
import { presets } from './period';
import { useReport } from './useReport';
import { kip, qty, shortDate } from '@/utils/format';

const { t } = useI18n();
const range = reactive({ ...presets().thisMonth });
const search = ref('');
const { data, error } = useReport(() => (range.from && range.to ? `/reports/tanks?date_from=${range.from}&date_to=${range.to}` : null));

const rows = computed(() => {
  const list = data.value?.customers || [];
  const s = (search.value || '').trim().toLowerCase();
  return s ? list.filter((c) => [c.name, c.code, c.village].some((x) => x && x.toLowerCase().includes(s))) : list;
});
const sum = (k) => rows.value.reduce((a, c) => a + c[k], 0);
const signed = (n) => (n > 0 ? `+${qty(n)}` : qty(n));
</script>

<style scoped>
.search {
  max-width: 240px;
}
</style>
