<template>
  <div>
    <ErrorState v-if="error" :message="error" @retry="load()" />
    <div v-else-if="!data" class="r-kpis"><v-skeleton-loader v-for="i in 3" :key="i" type="article" class="r-skel" /></div>
    <ReportSection v-else-if="!data.customers.length"><EmptyState icon="mdi-check-circle-outline" :title="t('reports.noOwing')" /></ReportSection>
    <template v-else>
      <div class="r-kpis">
        <KpiCard :label="t('reports.owingTotal')" :value="kip(data.total)" :unit="t('common.kip')" :icon="ICON.receivables" tone="error" alert>
          {{ t('reports.asOf', { date: shortDate(data.as_of) }) }}<template v-if="data.total_tanks_x100"> · {{ tankShare(data.total_tanks_x100) }} {{ t('common.tanks') }}</template>
        </KpiCard>
        <KpiCard :label="t('reports.owingCustomers')" :value="qty(data.customers.length)" :icon="ICON.customer" tone="info">
          {{ t('reports.openBillsN', { n: qty(openBills) }) }}
        </KpiCard>
        <KpiCard :label="t('reports.overdueCustomers', { n: data.alert_days })" :value="qty(overdue.length)" :icon="'mdi-alert-circle-outline'" tone="warning" :empty="!overdue.length">
          <template v-if="overdue.length">{{ kip(overdueAmount) }} {{ t('common.kip') }}</template>
        </KpiCard>
      </div>

      <div class="r-two">
        <ReportSection :title="t('reports.byCustomer')" :sub="t('reports.customersN', { n: qty(data.customers.length) })">
          <template v-if="lim.more.value" #actions>
            <v-btn variant="text" size="small" @click="lim.all.value = !lim.all.value">{{ lim.all.value ? t('common.showLess') : t('common.showAll', { n: qty(data.customers.length) }) }}</v-btn>
          </template>
          <v-table v-card-table density="comfortable" class="debtor-cards">
            <thead>
              <tr>
                <th class="sortable" @click="s.by('name')">{{ t('sales.customer') }} <v-icon :icon="s.icon('name')" size="14" /></th>
                <th>{{ t('master.phone') }}</th>
                <th class="num sortable" @click="s.by('open_bills')">{{ t('reports.openBills') }} <v-icon :icon="s.icon('open_bills')" size="14" /></th>
                <th class="sortable" @click="s.by('days_oldest')">{{ t('reports.oldest') }} <v-icon :icon="s.icon('days_oldest')" size="14" /></th>
                <th class="num sortable" @click="s.by('owing')">{{ t('reports.owing') }} <v-icon :icon="s.icon('owing')" size="14" /></th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in lim.shown.value" :key="c.customer_id">
                <td class="cust-cell"><div>{{ c.name }}</div><div class="text-muted code sub">{{ c.code }}</div></td>
                <td><a v-if="c.phone" :href="`tel:${c.phone}`" class="tel-link">{{ phoneText(c.phone) }}</a></td>
                <td class="num">{{ qty(c.open_bills) }}</td>
                <td class="nowrap">
                  {{ shortDate(c.oldest_bill) }}
                  <span :class="c.overdue ? 'age warn' : 'age'">{{ t('reports.daysAgo', { n: Math.max(0, c.days_oldest) }) }}</span>
                </td>
                <td class="num strong card-amt">{{ kip(c.owing) }}<div v-if="c.owing_tanks_x100" class="text-muted sub owe-tanks">{{ tankShare(c.owing_tanks_x100) }} {{ t('common.tanks') }}</div></td>
                <td>
                  <span class="row-acts">
                    <RowAction v-if="canPay" :icon="ICON.payment" :tip="t('dashboard.actPay')" labelled :to="{ name: 'payments', query: { customer: c.customer_id, back: '/reports?tab=receivables' } }" @click="keepSpot" />
                    <RowAction v-if="c.category === 'AGENT'" :icon="ICON.statement" :tip="t('reports.statement')" label-on-phone @click="$emit('statement', c.customer_id)" />
                    <!-- a customer has no statement: the gap keeps the pay buttons in one column on wide screens -->
                    <RowAction v-else ghost label-on-phone :icon="ICON.statement" :tip="t('reports.statement')" />
                  </span>
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td colspan="2">{{ t('common.total') }}</td>
                <td class="num">{{ qty(openBills) }}</td>
                <td />
                <td class="num">{{ kip(data.total) }}<div v-if="data.total_tanks_x100" class="text-muted sub owe-tanks">{{ tankShare(data.total_tanks_x100) }} {{ t('common.tanks') }}</div></td>
                <td />
              </tr>
            </tfoot>
          </v-table>
        </ReportSection>
        <ReportSection :title="t('reports.aging')" :sub="t('reports.agingSub')" pad>
          <ShareList :items="aging" tone="error" />
        </ReportSection>
      </div>
    </template>
  </div>
</template>

<script setup>
import ErrorState from '@/components/ErrorState.vue';
import { computed, nextTick, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import EmptyState from '@/components/EmptyState.vue';
import KpiCard from '@/components/KpiCard.vue';
import RowAction from '@/components/RowAction.vue';
import { useAuthStore } from '@/stores/auth';
import ReportSection from './ReportSection.vue';
import ShareList from './ShareList.vue';
import { useReport } from './useReport';
import { useLimit, useSort } from './reportTools';
import { kip, phoneText, qty, shortDate, tankShare } from '@/utils/format';
import { ICON } from '@/utils/icons';

defineEmits(['statement']);
const { t } = useI18n();
const canPay = useAuthStore().can('payments.create');
const { data, error, load } = useReport(() => '/reports/receivables');
const rows = computed(() => data.value?.customers || []);
const overdue = computed(() => rows.value.filter((c) => c.overdue));
const overdueAmount = computed(() => overdue.value.reduce((s, c) => s + c.owing, 0));
const openBills = computed(() => rows.value.reduce((s, c) => s + c.open_bills, 0));
const s = useSort(rows);
const lim = useLimit(s.sorted);

// Taking money from a row comes back here (?back=): to the same place in the list, not the top
const SPOT_KEY = 'receivables.spot';
function keepSpot() {
  sessionStorage.setItem(SPOT_KEY, JSON.stringify({ y: window.scrollY, all: lim.all.value, key: s.key.value, desc: s.desc.value, at: Date.now() }));
}
const stopSpot = watch(data, async (d) => {
  if (!d) return;
  stopSpot();
  let spot = null;
  try {
    spot = JSON.parse(sessionStorage.getItem(SPOT_KEY) || 'null');
  } catch {
    spot = null;
  }
  sessionStorage.removeItem(SPOT_KEY);
  if (!spot || Date.now() - spot.at > 10 * 60 * 1000) return; // left long ago: a fresh visit starts at the top
  lim.all.value = spot.all;
  s.key.value = spot.key;
  s.desc.value = spot.desc;
  await nextTick();
  // after the payment form has finished closing: until then the page's scroll is locked
  setTimeout(() => window.scrollTo(0, spot.y), 350);
});

// Debt grouped by how old each customer's oldest unpaid bill is
const BUCKETS = [
  { key: 'a', max: 7 },
  { key: 'b', max: 30 },
  { key: 'c', max: 60 },
  { key: 'd', max: Infinity },
];
const AGE_TONE = ['muted', 'caution', 'warning', 'error']; // greys to amber to red as debts age
const aging = computed(() => BUCKETS.map((b, i) => {
  const lo = i ? BUCKETS[i - 1].max : -Infinity;
  const list = rows.value.filter((c) => c.days_oldest > lo && c.days_oldest <= b.max);
  const value = list.reduce((sum, c) => sum + c.owing, 0);
  // colour grows with age: fresh debt grey, then amber, red only for the oldest
  return { key: b.key, tone: AGE_TONE[i], label: `${t(`reports.age.${b.key}`)} · ${t('reports.customersN', { n: list.length })}`, value, text: kip(value) };
}));

defineExpose({
  printRange: computed(() => (data.value?.as_of ? t('reports.asOf', { date: shortDate(data.value.as_of) }) : '')),
  csv: () => ({
    name: `receivables-${data.value?.as_of || ''}`,
    rows: [
      [t('sales.customer'), t('master.phone'), t('reports.openBills'), t('reports.oldest'), t('reports.owing')],
      ...rows.value.map((c) => [`${c.name} (${c.code})`, c.phone, c.open_bills, c.oldest_bill, c.owing]),
    ],
  }),
});
</script>

<style scoped>
.owe-tanks {
  font-weight: 400;
}
/* a long name keeps at most two lines on a wide screen (it broke into three while other columns had room) */
@media (min-width: 600px) {
  .cust-cell {
    min-width: 170px;
  }
}
.nowrap {
  white-space: nowrap;
}
.age {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  margin-left: var(--sp-2);
}
.age.warn {
  color: var(--c-warning);
  font-weight: 600;
}
</style>
