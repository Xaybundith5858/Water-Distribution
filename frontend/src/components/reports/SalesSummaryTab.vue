<template>
  <div>
    <RangeBar v-model="range" />
    <ErrorState v-if="error" :message="error" @retry="load()" />
    <div v-else-if="!data" class="r-kpis"><v-skeleton-loader v-for="i in 4" :key="i" type="article" class="r-skel" /></div>
    <ReportSection v-else-if="!data.days.length"><EmptyState icon="mdi-chart-bar" :title="t('reports.noSales')" /></ReportSection>
    <template v-else>
      <div class="r-kpis">
        <KpiCard :label="t('reports.revenue')" :value="kip(data.totals.revenue)" :unit="t('common.kip')" :icon="ICON.sales">
          {{ t('reports.billsN', { n: qty(data.totals.bills) }) }}
          <template v-if="revChange !== null"> · <span :class="revChange >= 0 ? 'up' : 'down'">{{ revChange >= 0 ? '▲' : '▼' }} {{ Math.abs(revChange) }}%</span> {{ t('reports.vsPrev', { range: rangeText(prev) }) }}</template>
        </KpiCard>
        <KpiCard :label="t('reports.fillOut')" :value="qty(data.totals.fill_out)" :unit="t('common.tanks')" :icon="ICON.wash" tone="info" :empty="!data.totals.fill_out">
          {{ t('reports.fillSplit', { charged: qty(data.totals.fill_charged), bonus: qty(data.totals.fill_bonus), gift: qty(fillGift) }) }}
        </KpiCard>
        <KpiCard :label="t('reports.owingInRange')" :value="kip(data.totals.owing)" :unit="t('common.kip')" :icon="ICON.receivables" tone="error" :alert="data.totals.owing > 0" :empty="!data.totals.owing">
          {{ t('reports.customersN', { n: qty(owingCustomers) }) }}
        </KpiCard>
        <KpiCard :label="t('reports.avgBill')" :value="kip(avgBill)" :unit="t('common.kip')" :icon="ICON.sale" tone="success">
          {{ t('reports.avgBillSub') }}
        </KpiCard>
      </div>

      <div class="r-two">
        <ReportSection :title="t('reports.dailyRevenue')" :sub="t('common.kip')" pad>
          <BarChart :items="dayBars" :label="t('reports.dailyRevenue')" />
        </ReportSection>
        <ReportSection :title="t('reports.byChannel')" :sub="t('reports.channelShare')" pad>
          <ShareList :items="channelBars" />
        </ReportSection>
      </div>

      <ReportSection :title="t('reports.byCustomer')" :sub="t('reports.customersN', { n: qty(data.customers.length) })" class="r-gap">
        <template v-if="cust.more.value" #actions>
          <v-btn variant="text" size="small" @click="cust.all.value = !cust.all.value">{{ cust.all.value ? t('common.showLess') : t('common.showAll', { n: qty(data.customers.length) }) }}</v-btn>
        </template>
        <v-table v-card-table density="compact">
          <thead>
            <tr>
              <th class="sortable" @click="cs.by('name')">{{ t('sales.customer') }} <v-icon :icon="cs.icon('name')" size="14" /></th>
              <th class="num sortable" @click="cs.by('bills')">{{ t('reports.bills') }} <v-icon :icon="cs.icon('bills')" size="14" /></th>
              <th class="num sortable" @click="cs.by('fill_out')">{{ t('reports.fillOut') }} <v-icon :icon="cs.icon('fill_out')" size="14" /></th>
              <th class="num">{{ t('reports.bonus') }}</th>
              <th v-if="hasGift" class="num">{{ t('reports.gift') }}</th>
              <th class="num sortable" @click="cs.by('revenue')">{{ t('reports.revenue') }} <v-icon :icon="cs.icon('revenue')" size="14" /></th>
              <th class="num sortable" @click="cs.by('owing')">{{ t('reports.owing') }} <v-icon :icon="cs.icon('owing')" size="14" /></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in cust.shown.value" :key="c.customer_id">
              <td>{{ c.name }}<span class="text-muted code">{{ c.code }}</span></td>
              <td class="num">{{ qty(c.bills) }}</td>
              <td class="num">{{ c.fill_out ? qty(c.fill_out) : '' }}</td>
              <td class="num">{{ c.fill_bonus ? qty(c.fill_bonus) : '' }}</td>
              <td v-if="hasGift" class="num">{{ c.gift ? qty(c.gift) : '' }}</td>
              <td class="num">{{ kip(c.revenue) }}</td>
              <td class="num" :class="{ 'text-error': c.owing > 0 }">{{ c.owing ? kip(c.owing) : '' }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td>{{ cust.more.value && !cust.all.value ? t('reports.totalAll', { n: qty(cust.rowsCount.value) }) : t('common.total') }}</td>
              <td class="num">{{ qty(data.totals.bills) }}</td>
              <td class="num">{{ qty(data.totals.fill_out) }}</td>
              <td class="num">{{ data.totals.fill_bonus ? qty(data.totals.fill_bonus) : '' }}</td>
              <td v-if="hasGift" class="num">{{ data.totals.gift ? qty(data.totals.gift) : '' }}</td>
              <td class="num">{{ kip(data.totals.revenue) }}</td>
              <td class="num">{{ data.totals.owing ? kip(data.totals.owing) : '' }}</td>
            </tr>
          </tfoot>
        </v-table>
      </ReportSection>

      <ReportSection :title="t('reports.byDay')" class="r-gap">
        <template v-if="days.more.value" #actions>
          <v-btn variant="text" size="small" @click="days.all.value = !days.all.value">{{ days.all.value ? t('common.showLess') : t('common.showAll', { n: qty(data.days.length) }) }}</v-btn>
        </template>
        <v-table v-card-table density="compact">
          <thead>
            <tr><th>{{ t('common.date') }}</th><th class="num">{{ t('reports.bills') }}</th><th class="num">{{ t('reports.fillOut') }}</th><th class="num">{{ t('reports.bonus') }}</th><th v-if="hasGift" class="num">{{ t('reports.gift') }}</th><th class="num">{{ t('reports.revenue') }}</th><th class="num">{{ t('reports.owing') }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="d in days.shown.value" :key="d.date">
              <td>{{ shortDate(d.date) }}</td>
              <td class="num">{{ qty(d.bills) }}</td>
              <td class="num">{{ d.fill_out ? qty(d.fill_out) : '' }}</td>
              <td class="num">{{ d.fill_bonus ? qty(d.fill_bonus) : '' }}</td>
              <td v-if="hasGift" class="num">{{ d.gift ? qty(d.gift) : '' }}</td>
              <td class="num">{{ kip(d.revenue) }}</td>
              <td class="num" :class="{ 'text-error': d.owing > 0 }">{{ d.owing ? kip(d.owing) : '' }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td>{{ days.more.value && !days.all.value ? t('reports.totalAll', { n: qty(data.days.length) }) : t('common.total') }}</td>
              <td class="num">{{ qty(data.totals.bills) }}</td>
              <td class="num">{{ qty(data.totals.fill_out) }}</td>
              <td class="num">{{ data.totals.fill_bonus ? qty(data.totals.fill_bonus) : '' }}</td>
              <td v-if="hasGift" class="num">{{ data.totals.gift ? qty(data.totals.gift) : '' }}</td>
              <td class="num">{{ kip(data.totals.revenue) }}</td>
              <td class="num">{{ data.totals.owing ? kip(data.totals.owing) : '' }}</td>
            </tr>
          </tfoot>
        </v-table>
      </ReportSection>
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
import BarChart from './BarChart.vue';
import ShareList from './ShareList.vue';
import { presets } from './period';
import { useReport } from './useReport';
import { change, fullRange, previousRange, rangeText, useLimit, useSort } from './reportTools';
import { addDays, dayFromQuery, kip, qty, shortDate } from '@/utils/format';
import { useRoute } from 'vue-router';
import { ICON } from '@/utils/icons';

const { t } = useI18n();
// opened from the dashboard's "several days": starts on the day picked there (?from=&to=)
const route = useRoute();
const qFrom = dayFromQuery(route.query.from);
const qTo = dayFromQuery(route.query.to);
const range = reactive(qFrom && qTo && qFrom <= qTo ? { from: qFrom, to: qTo } : { ...presets().thisMonth });
const url = (r) => (r.from && r.to ? `/reports/sales-summary?date_from=${r.from}&date_to=${r.to}` : null);
const { data, error, load } = useReport(() => url(range));
// Same report for the period just before, only for the comparison under revenue
const prev = computed(() => (range.from && range.to ? previousRange(range) : { from: '', to: '' }));
const { data: before } = useReport(() => url(prev.value));
const revChange = computed(() => (data.value && before.value ? change(data.value.totals.revenue, before.value.totals.revenue) : null));

// Fill tanks given free (not bonus): out = charged + bonus + gift
const fillGift = computed(() => Math.max(0, data.value.totals.fill_out - data.value.totals.fill_charged - data.value.totals.fill_bonus));
const owingCustomers = computed(() => data.value.customers.filter((c) => c.owing > 0).length);
// Display only: whole kip, rounded
const avgBill = computed(() => (data.value.totals.bills ? Math.round(data.value.totals.revenue / data.value.totals.bills) : 0));

// Every day of the range gets a bar, days without sales too (ranges over 3 months show sale days only)
const dayBars = computed(() => {
  const byDate = new Map(data.value.days.map((d) => [d.date, d.revenue]));
  const out = [];
  const span = (new Date(`${range.to}T00:00:00Z`) - new Date(`${range.from}T00:00:00Z`)) / 86400000;
  const dates = span <= 92 ? Array.from({ length: span + 1 }, (_, i) => addDays(range.from, i)) : [...byDate.keys()];
  for (const date of dates) out.push({ key: date, label: shortDate(date).slice(0, 5), value: byDate.get(date) || 0, text: kip(byDate.get(date) || 0) });
  return out;
});
const channelBars = computed(() => data.value.channels.map((c) => ({ key: c.channel, label: t(`channel.${c.channel}`), value: c.revenue, text: kip(c.revenue) })));

const custRows = computed(() => data.value?.customers || []);
const cs = useSort(custRows);
// the free-tank column shows only when the range has any (the Excel/CSV keeps it)
const hasGift = computed(() => !!data.value?.totals.gift);
const cust = useLimit(cs.sorted);
// newest day first, so today is always in the first rows even before "show all"
const days = useLimit(computed(() => [...(data.value?.days || [])].reverse()));

defineExpose({
  printRange: computed(() => fullRange(range)),
  csv: () => ({
    name: `sales-${range.from}_${range.to}`,
    rows: [
      [t('sales.customer'), t('reports.bills'), t('reports.fillOut'), t('reports.bonus'), t('reports.gift'), t('reports.revenue'), t('reports.owing')],
      ...(data.value?.customers || []).map((c) => [`${c.name} (${c.code})`, c.bills, c.fill_out, c.fill_bonus, c.gift, c.revenue, c.owing]),
    ],
  }),
});
</script>
