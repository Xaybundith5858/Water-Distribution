<template>
  <div class="report-body">
    <v-alert v-if="error" type="error" density="compact">{{ error }}</v-alert>
    <v-skeleton-loader v-else-if="!data" type="table" />
    <EmptyState v-else-if="!data.customers.length" icon="mdi-check-circle-outline" :title="t('reports.noOwing')" />
    <template v-else>
      <div class="figures">
        <div class="figure"><span class="text-muted">{{ t('reports.owingTotal') }}</span><span class="num big text-error">{{ kip(data.total) }}</span></div>
        <div class="figure"><span class="text-muted">{{ t('reports.owingCustomers') }}</span><span class="num big">{{ qty(data.customers.length) }}</span></div>
        <div class="figure"><span class="text-muted">{{ t('reports.overdueCustomers', { n: data.alert_days }) }}</span><span class="num big" :class="{ 'text-warning': overdue > 0 }">{{ qty(overdue) }}</span></div>
      </div>
      <v-table density="comfortable">
        <thead>
          <tr><th>{{ t('sales.customer') }}</th><th>{{ t('master.phone') }}</th><th class="num">{{ t('reports.openBills') }}</th><th>{{ t('reports.oldest') }}</th><th class="num">{{ t('reports.owing') }}</th><th /></tr>
        </thead>
        <tbody>
          <tr v-for="c in data.customers" :key="c.customer_id">
            <td>{{ c.name }}<span class="text-muted code">{{ c.code }}</span></td>
            <td>{{ c.phone }}</td>
            <td class="num">{{ qty(c.open_bills) }}</td>
            <td>
              {{ shortDate(c.oldest_bill) }}
              <span :class="c.overdue ? 'text-warning' : 'text-muted'" class="days">{{ t('reports.daysAgo', { n: c.days_oldest }) }}</span>
            </td>
            <td class="num strong">{{ kip(c.owing) }}</td>
            <td class="num">
              <v-btn v-if="c.category === 'AGENT'" size="small" variant="text" @click="$emit('statement', c.customer_id)">{{ t('reports.statement') }}</v-btn>
            </td>
          </tr>
        </tbody>
      </v-table>
      <p class="text-muted as-of">{{ t('reports.asOf', { date: shortDate(data.as_of) }) }}</p>
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import EmptyState from '@/components/EmptyState.vue';
import { useReport } from './useReport';
import { kip, qty, shortDate } from '@/utils/format';

defineEmits(['statement']);
const { t } = useI18n();
const { data, error } = useReport(() => '/reports/receivables');
const overdue = computed(() => data.value.customers.filter((c) => c.overdue).length);
</script>
