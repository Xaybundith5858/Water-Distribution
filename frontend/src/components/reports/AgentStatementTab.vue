<template>
  <div>
    <div class="range-bar no-print">
      <v-autocomplete v-model="customerId" :items="agents.items.value" item-title="name" item-value="id" :label="t('reports.agent')" density="compact" hide-details class="grow" />
      <MonthField v-model="period" :label="t('reports.period')" density="compact" hide-details />
    </div>
    <div>
      <v-alert v-if="companyError" type="warning" density="compact" class="mb-3 no-print">{{ companyError }}</v-alert>
      <ErrorState v-if="error" :message="error" @retry="load()" />
      <ReportSection v-else-if="!customerId"><EmptyState icon="mdi-account-search-outline" :title="t('reports.pickAgent')" /></ReportSection>
      <v-skeleton-loader v-else-if="!data" type="table" />
      <template v-else>
        <div class="print-head">
          <div class="strong">{{ company?.name }}</div>
          <div>{{ t('reports.statementTitle', { name: data.customer.name, period: periodLabel }) }}</div>
        </div>
        <div class="r-kpis">
          <KpiCard :label="t('reports.opening')" :value="kip(data.opening)" :unit="t('common.kip')" :icon="ICON.openingDebt" tone="info" :empty="!data.opening" />
          <KpiCard :label="t('reports.pickups')" :value="kip(data.totals.debit)" :unit="t('common.kip')" :icon="ICON.wash" :empty="!data.totals.debit">{{ t('reports.tanksSplit', { tanks: qty(data.totals.tanks), bonus: qty(data.totals.bonus) }) }}</KpiCard>
          <KpiCard :label="t('reports.paidIn')" :value="kip(data.totals.credit)" :unit="t('common.kip')" :icon="ICON.payment" tone="success" :empty="!data.totals.credit" />
          <KpiCard :label="t('reports.closing')" :value="kip(data.closing)" :unit="t('common.kip')" :icon="ICON.receivables" tone="error" :alert="data.closing > 0" :empty="!data.closing" />
        </div>
        <p v-if="data.bonus_period" class="text-muted bonus-line">
          {{ t('reports.bonusLine', { base: qty(data.bonus_period.base_qty), entitled: qty(data.bonus_period.entitled_qty), used: qty(data.bonus_period.used_qty) }) }}
        </p>

        <ReportSection v-if="data.lines.length" :title="t('reports.statementTitle', { name: data.customer.name, period: periodLabel })">
        <v-table v-card-table density="compact" class="statement">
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
        </ReportSection>
        <ReportSection v-else><EmptyState icon="mdi-calendar-blank-outline" :title="t('reports.noLines')" /></ReportSection>
      </template>
    </div>
  </div>
</template>

<script setup>
import ErrorState from '@/components/ErrorState.vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import EmptyState from '@/components/EmptyState.vue';
import KpiCard from '@/components/KpiCard.vue';
import ReportSection from './ReportSection.vue';
import { ICON } from '@/utils/icons';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { useReport } from './useReport';
import { kip, monthISO, qty, shortDate } from '@/utils/format';
import MonthField from '@/components/MonthField.vue';

const props = defineProps({ initialCustomer: { type: Number, default: null } });
const { t } = useI18n();
const agents = useLookup('customers', '&category=AGENT');
const customerId = ref(props.initialCustomer);
// few agents: open on the first one instead of an empty page (the user can still pick another)
watch(() => agents.items.value, (list) => {
  if (!customerId.value && list?.length) customerId.value = list[0].id;
}, { immediate: true });
const period = ref(monthISO());
const company = ref(null);
const companyError = ref('');
const toMessage = useApiError();
api('/company').then((c) => (company.value = c)).catch((err) => (companyError.value = toMessage(err)));

const periodLabel = computed(() => period.value.split('-').reverse().join('/'));
const { data, error, load } = useReport(() => (customerId.value && period.value ? `/reports/agent-statement?customer_id=${customerId.value}&period=${period.value}` : null));

const paymentLabel = (l) => [t(`method.${l.method}`), l.tank_count ? t('reports.forTanks', { n: qty(l.tank_count) }) : ''].filter(Boolean).join(' · ');
defineExpose({
  csv: () => ({
    name: `statement-${data.value?.customer?.code || ''}-${period.value}`,
    rows: [
      [t('common.date'), t('reports.doc'), t('common.tanks'), t('reports.bonus'), t('sales.unitPrice'), t('reports.debit'), t('reports.credit'), t('reports.balance')],
      ['', t('reports.opening'), '', '', '', '', '', data.value?.opening ?? ''],
      ...(data.value?.lines || []).map((l) => [l.date, l.doc_no, l.tanks || '', l.bonus || '', l.price || '', l.debit || '', l.credit || '', l.balance]),
    ],
  }),
});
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
