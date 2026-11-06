<template>
  <div>
    <RangeBar v-model="range" />
    <div class="report-body">
      <v-alert v-if="error" type="error" density="compact">{{ error }}</v-alert>
      <v-skeleton-loader v-else-if="!data" type="table" />
      <EmptyState v-else-if="!data.bills && !data.expenses" icon="mdi-finance" :title="t('reports.noProfit')" />
      <template v-else>
        <div class="figures">
          <div class="figure"><span class="text-muted">{{ t('reports.revenue') }}</span><span class="num big">{{ kip(data.revenue) }}</span><span class="text-muted sub">{{ t('reports.billsN', { n: qty(data.bills) }) }}</span></div>
          <div class="figure"><span class="text-muted">{{ t('reports.expenses') }}</span><span class="num big">{{ kip(data.expenses) }}</span></div>
          <div class="figure"><span class="text-muted">{{ t('reports.profit') }}</span><span class="num big strong" :class="{ 'text-error': data.profit < 0 }">{{ kip(data.profit) }}</span></div>
        </div>
        <div class="section-title">{{ t('reports.expensesByCategory') }}</div>
        <v-table v-if="data.categories.length" density="compact">
          <tbody>
            <tr v-for="c in data.categories" :key="c.category_id">
              <td>{{ c.name }}</td>
              <td class="text-muted">{{ t('reports.itemsN', { n: c.count }) }}</td>
              <td class="num">{{ kip(c.amount) }}</td>
            </tr>
          </tbody>
          <tfoot><tr><td colspan="2">{{ t('common.total') }}</td><td class="num">{{ kip(data.expenses) }}</td></tr></tfoot>
        </v-table>
        <p v-else class="text-muted">{{ t('reports.noExpenses') }}</p>
        <v-alert v-if="data.wash_wages_earned" type="info" variant="tonal" density="compact" class="mt-4">
          {{ t('reports.washWagesNote', { n: kip(data.wash_wages_earned) }) }}
        </v-alert>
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
import { kip, qty } from '@/utils/format';

const { t } = useI18n();
const range = reactive({ ...presets().thisMonth });
const { data, error } = useReport(() => (range.from && range.to ? `/reports/profit?date_from=${range.from}&date_to=${range.to}` : null));
</script>
