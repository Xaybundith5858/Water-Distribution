<template>
  <div>
    <div class="filter-bar no-print">
      <v-autocomplete v-model="customerId" :items="agents.items.value" item-title="name" item-value="id" :label="t('reports.agent')" density="compact" hide-details class="grow" />
      <v-text-field v-model="period" type="month" :label="t('reports.period')" density="compact" hide-details />
      <v-spacer />
      <v-btn v-if="data" variant="text" prepend-icon="mdi-printer-outline" @click="print">{{ t('reports.print') }}</v-btn>
    </div>
    <div class="report-body">
      <v-alert v-if="companyError" type="warning" density="compact" class="mb-3 no-print">{{ companyError }}</v-alert>
      <v-alert v-if="error" type="error" density="compact">{{ error }}</v-alert>
      <EmptyState v-else-if="!customerId" icon="mdi-account-search-outline" :title="t('reports.pickAgent')" />
      <v-skeleton-loader v-else-if="!data" type="table" />
      <template v-else>
        <div class="print-head">
          <div class="strong">{{ company?.name }}</div>
          <div>{{ t('reports.statementTitle', { name: data.customer.name, period: periodLabel }) }}</div>
        </div>
        <div class="figures">
          <div class="figure"><span class="text-muted">{{ t('reports.opening') }}</span><span class="num big">{{ kip(data.opening) }}</span></div>
          <div class="figure"><span class="text-muted">{{ t('reports.pickups') }}</span><span class="num big">{{ kip(data.totals.debit) }}</span><span class="text-muted sub">{{ t('reports.tanksSplit', { tanks: qty(data.totals.tanks), bonus: qty(data.totals.bonus) }) }}</span></div>
          <div class="figure"><span class="text-muted">{{ t('reports.paidIn') }}</span><span class="num big">{{ kip(data.totals.credit) }}</span></div>
          <div class="figure"><span class="text-muted">{{ t('reports.closing') }}</span><span class="num big strong" :class="{ 'text-error': data.closing > 0 }">{{ kip(data.closing) }}</span></div>
        </div>
        <p v-if="data.bonus_period" class="text-muted bonus-line">
          {{ t('reports.bonusLine', { base: qty(data.bonus_period.base_qty), entitled: qty(data.bonus_period.entitled_qty), used: qty(data.bonus_period.used_qty) }) }}
        </p>

        <v-table v-if="data.lines.length" density="compact" class="statement">
          <thead>
            <tr>
              <th>{{ t('common.date') }}</th><th>{{ t('reports.doc') }}</th>
              <th class="num">{{ t('common.tanks') }}</th><th class="num">{{ t('reports.bonus') }}</th><th class="num">{{ t('sales.unitPrice') }}</th>
              <th class="num">{{ t('reports.debit') }}</th><th class="num">{{ t('reports.credit') }}</th><th class="num">{{ t('reports.balance') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr class="muted-row"><td colspan="7">{{ t('reports.opening') }}</td><td class="num">{{ kip(data.opening) }}</td></tr>
            <tr v-for="l in data.lines" :key="`${l.type}-${l.id}`">
              <td>{{ shortDate(l.date) }}</td>
              <td>
                {{ l.doc_no }}
                <span class="text-muted sub">{{ l.type === 'SALE' ? t(`shift.${l.shift}`) : l.type === 'OPENING' ? t('opening.title') : paymentLabel(l) }}</span>
              </td>
              <td class="num">{{ l.tanks ? qty(l.tanks) : '' }}</td>
              <td class="num">{{ l.bonus ? qty(l.bonus) : '' }}</td>
              <td class="num">{{ l.price ? kip(l.price) : '' }}</td>
              <td class="num">{{ l.debit ? kip(l.debit) : '' }}</td>
              <td class="num">{{ l.credit ? kip(l.credit) : '' }}</td>
              <td class="num strong">{{ kip(l.balance) }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td colspan="2">{{ t('common.total') }}</td>
              <td class="num">{{ qty(data.totals.tanks) }}</td>
              <td class="num">{{ data.totals.bonus ? qty(data.totals.bonus) : '' }}</td>
              <td />
              <td class="num">{{ kip(data.totals.debit) }}</td>
              <td class="num">{{ kip(data.totals.credit) }}</td>
              <td class="num">{{ kip(data.closing) }}</td>
            </tr>
          </tfoot>
        </v-table>
        <EmptyState v-else icon="mdi-calendar-blank-outline" :title="t('reports.noLines')" />
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import EmptyState from '@/components/EmptyState.vue';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { useReport } from './useReport';
import { kip, monthISO, qty, shortDate } from '@/utils/format';

const props = defineProps({ initialCustomer: { type: Number, default: null } });
const { t } = useI18n();
const agents = useLookup('customers', '&category=AGENT');
const customerId = ref(props.initialCustomer);
const period = ref(monthISO());
const company = ref(null);
const companyError = ref('');
const toMessage = useApiError();
api('/company').then((c) => (company.value = c)).catch((err) => (companyError.value = toMessage(err)));

const periodLabel = computed(() => period.value.split('-').reverse().join('/'));
const { data, error } = useReport(() => (customerId.value && period.value ? `/reports/agent-statement?customer_id=${customerId.value}&period=${period.value}` : null));

const paymentLabel = (l) => [t(`method.${l.method}`), l.tank_count ? t('reports.forTanks', { n: qty(l.tank_count) }) : ''].filter(Boolean).join(' · ');
const print = () => window.print();
</script>

<style scoped>
.bonus-line {
  font-size: var(--fs-sm);
  margin: 0 0 var(--sp-3);
}
.muted-row td {
  color: var(--c-text-muted);
}
.print-head {
  display: none;
}
@media print {
  .print-head {
    display: block;
    margin-bottom: var(--sp-3);
  }
}
</style>
