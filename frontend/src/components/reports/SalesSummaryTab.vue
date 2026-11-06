<template>
  <div>
    <RangeBar v-model="range" />
    <div class="report-body">
      <v-alert v-if="error" type="error" density="compact">{{ error }}</v-alert>
      <v-skeleton-loader v-else-if="!data" type="table" />
      <EmptyState v-else-if="!data.days.length" icon="mdi-chart-bar" :title="t('reports.noSales')" />
      <template v-else>
        <div class="figures">
          <div class="figure"><span class="text-muted">{{ t('reports.revenue') }}</span><span class="num big">{{ kip(data.totals.revenue) }}</span><span class="text-muted sub">{{ t('reports.billsN', { n: qty(data.totals.bills) }) }}</span></div>
          <div class="figure"><span class="text-muted">{{ t('reports.fillOut') }}</span><span class="num big">{{ qty(data.totals.fill_out) }}</span><span class="text-muted sub">{{ t('reports.fillSplit', { charged: qty(data.totals.fill_charged), bonus: qty(data.totals.fill_bonus) }) }}</span></div>
          <div class="figure"><span class="text-muted">{{ t('reports.owingInRange') }}</span><span class="num big" :class="{ 'text-error': data.totals.owing > 0 }">{{ kip(data.totals.owing) }}</span></div>
        </div>

        <div class="section-title">{{ t('reports.byChannel') }}</div>
        <v-table density="compact">
          <thead><tr><th>{{ t('sales.channel') }}</th><th class="num">{{ t('reports.bills') }}</th><th class="num">{{ t('reports.revenue') }}</th></tr></thead>
          <tbody>
            <tr v-for="c in data.channels" :key="c.channel"><td>{{ t(`channel.${c.channel}`) }}</td><td class="num">{{ qty(c.bills) }}</td><td class="num">{{ kip(c.revenue) }}</td></tr>
          </tbody>
        </v-table>

        <div class="section-title">{{ t('reports.byCustomer') }}</div>
        <v-table density="compact">
          <thead>
            <tr><th>{{ t('sales.customer') }}</th><th class="num">{{ t('reports.bills') }}</th><th class="num">{{ t('reports.fillOut') }}</th><th class="num">{{ t('reports.bonus') }}</th><th class="num">{{ t('reports.revenue') }}</th><th class="num">{{ t('reports.owing') }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="c in data.customers" :key="c.customer_id">
              <td>{{ c.name }}<span class="text-muted code">{{ c.code }}</span></td>
              <td class="num">{{ qty(c.bills) }}</td>
              <td class="num">{{ c.fill_out ? qty(c.fill_out) : '' }}</td>
              <td class="num">{{ c.fill_bonus ? qty(c.fill_bonus) : '' }}</td>
              <td class="num">{{ kip(c.revenue) }}</td>
              <td class="num" :class="{ 'text-error': c.owing > 0 }">{{ c.owing ? kip(c.owing) : '' }}</td>
            </tr>
          </tbody>
        </v-table>

        <div class="section-title">{{ t('reports.byDay') }}</div>
        <v-table density="compact">
          <thead>
            <tr><th>{{ t('common.date') }}</th><th class="num">{{ t('reports.bills') }}</th><th class="num">{{ t('reports.fillOut') }}</th><th class="num">{{ t('reports.bonus') }}</th><th class="num">{{ t('reports.gift') }}</th><th class="num">{{ t('reports.revenue') }}</th><th class="num">{{ t('reports.owing') }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="d in data.days" :key="d.date">
              <td>{{ shortDate(d.date) }}</td>
              <td class="num">{{ qty(d.bills) }}</td>
              <td class="num">{{ d.fill_out ? qty(d.fill_out) : '' }}</td>
              <td class="num">{{ d.fill_bonus ? qty(d.fill_bonus) : '' }}</td>
              <td class="num">{{ d.gift ? qty(d.gift) : '' }}</td>
              <td class="num">{{ kip(d.revenue) }}</td>
              <td class="num" :class="{ 'text-error': d.owing > 0 }">{{ d.owing ? kip(d.owing) : '' }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td>{{ t('common.total') }}</td>
              <td class="num">{{ qty(data.totals.bills) }}</td>
              <td class="num">{{ qty(data.totals.fill_out) }}</td>
              <td class="num">{{ data.totals.fill_bonus ? qty(data.totals.fill_bonus) : '' }}</td>
              <td class="num">{{ data.totals.gift ? qty(data.totals.gift) : '' }}</td>
              <td class="num">{{ kip(data.totals.revenue) }}</td>
              <td class="num">{{ data.totals.owing ? kip(data.totals.owing) : '' }}</td>
            </tr>
          </tfoot>
        </v-table>
      </template>
    </div>
  </div>
</template>

<script setup>
import { reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import EmptyState from '@/components/EmptyState.vue';
import RangeBar from './RangeBar.vue';
import { presets } from './period';
import { useReport } from './useReport';
import { kip, qty, shortDate } from '@/utils/format';

const { t } = useI18n();
const range = reactive({ ...presets().thisMonth });
const { data, error } = useReport(() => (range.from && range.to ? `/reports/sales-summary?date_from=${range.from}&date_to=${range.to}` : null));
</script>
