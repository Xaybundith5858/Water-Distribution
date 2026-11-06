<template>
  <div>
    <div class="page-head">
      <div>
        <h1 class="page-title">{{ t('dashboard.greeting', { name: auth.displayName }) }}</h1>
        <div class="text-muted">{{ longDate }}</div>
      </div>
      <div class="head-actions">
        <v-text-field v-model="day" type="date" :max="today" density="compact" hide-details class="day-input" :aria-label="t('common.date')" />
        <v-btn v-if="day !== today" variant="text" @click="day = today">{{ t('dashboard.today') }}</v-btn>
        <v-btn v-if="auth.can('sales.create')" color="primary" variant="flat" prepend-icon="mdi-plus" :to="{ name: 'sales' }">{{ t('sales.new') }}</v-btn>
      </div>
    </div>

    <v-alert v-if="error" type="error" density="compact" class="mb-4">{{ error }}</v-alert>
    <v-skeleton-loader v-else-if="!data" type="card, card" />

    <template v-else>
      <div class="kpis" :class="{ wide: money }">
        <div class="kpi">
          <div class="kpi-label">{{ t('dashboard.tanksOut') }}</div>
          <div class="kpi-value">{{ qty(data.tanks.out) }}</div>
          <div v-if="!data.tanks.bills" class="kpi-sub">{{ t('dashboard.noSales') }}</div>
          <div v-else class="kpi-sub">
            {{ t('dashboard.charged') }} {{ qty(data.tanks.charged) }}
            <template v-if="data.tanks.bonus"> · {{ t('dashboard.bonus') }} {{ qty(data.tanks.bonus) }}</template>
            <template v-if="data.tanks.gift"> · {{ t('dashboard.gift') }} {{ qty(data.tanks.gift) }}</template>
          </div>
        </div>
        <div class="kpi">
          <div class="kpi-label">{{ t('dashboard.washed') }}</div>
          <div class="kpi-value">{{ qty(data.tanks.washed) }}</div>
          <div class="kpi-sub" :class="{ warn: washGap !== 0 && (data.tanks.washed || data.tanks.out) }">
            <template v-if="!data.tanks.washed && !data.tanks.out">{{ t('dashboard.noWash') }}</template>
            <template v-else-if="washGap === 0">{{ t('dashboard.washMatches') }}</template>
            <template v-else>{{ t(washGap > 0 ? 'dashboard.washMore' : 'dashboard.washLess', { n: qty(Math.abs(washGap)) }) }}</template>
          </div>
        </div>
        <template v-if="money">
          <div class="kpi">
            <div class="kpi-label">{{ t('dashboard.sales') }}</div>
            <div class="kpi-value">{{ kip(money.revenue) }}</div>
            <div class="kpi-sub">{{ data.tanks.bills ? t('dashboard.bills', { n: data.tanks.bills }) : t('dashboard.noSales') }}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">{{ t('dashboard.received') }}</div>
            <div class="kpi-value">{{ kip(money.received_total) }}</div>
            <div class="kpi-sub">{{ money.expenses ? t('dashboard.spent', { n: kip(money.expenses) }) : t('dashboard.noSpend') }}</div>
          </div>
          <router-link v-if="auth.can('reports.view')" :to="{ name: 'reports', query: { tab: 'receivables' } }" class="kpi kpi-link">
            <div class="kpi-label">{{ t('dashboard.owing') }}</div>
            <div class="kpi-value" :class="{ 'text-error': money.owing_total > 0 }">{{ kip(money.owing_total) }}</div>
            <div class="kpi-sub">{{ t('dashboard.owingCustomers', { n: money.owing_customers }) }}</div>
          </router-link>
        </template>
      </div>

      <div class="panels" :class="{ single: !money }">
        <v-card>
          <div class="panel-title">{{ t('dashboard.agentsToday') }}</div>
          <v-table v-if="data.agents.length" density="comfortable">
            <thead>
              <tr><th>{{ t('sales.customer') }}</th><th>{{ t('sales.shift') }}</th><th class="num">{{ t('common.tanks') }}</th><th class="num">{{ t('dashboard.bonus') }}</th></tr>
            </thead>
            <tbody>
              <tr v-for="a in data.agents" :key="`${a.customer_id}-${a.shift}`">
                <td>{{ a.name }}</td>
                <td>{{ t(`shift.${a.shift}`) }}</td>
                <td class="num">{{ qty(a.tanks) }}</td>
                <td class="num">{{ a.bonus ? qty(a.bonus) : '' }}</td>
              </tr>
            </tbody>
            <tfoot v-if="data.agents.length > 1">
              <tr><td colspan="2">{{ t('common.total') }}</td><td class="num">{{ qty(agentTanks) }}</td><td class="num">{{ agentBonus ? qty(agentBonus) : '' }}</td></tr>
            </tfoot>
          </v-table>
          <EmptyState v-else icon="mdi-truck-outline" :title="t('dashboard.noAgents')" />
        </v-card>

        <v-card v-if="money">
          <div class="panel-title">{{ t('dashboard.receivedBy') }}</div>
          <v-table v-if="money.received.length" density="comfortable">
            <tbody>
              <tr v-for="r in money.received" :key="r.account_id">
                <td><v-icon :icon="r.type === 'CASH' ? 'mdi-cash' : 'mdi-bank-outline'" size="18" class="acc-icon" />{{ r.name }}</td>
                <td class="text-muted">{{ t('dashboard.count', { n: r.count }) }}</td>
                <td class="num">{{ kip(r.amount) }}</td>
              </tr>
            </tbody>
          </v-table>
          <EmptyState v-else icon="mdi-cash-remove" :title="t('dashboard.noReceived')" />
        </v-card>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useApiError } from '@/composables/useApiError';
import EmptyState from '@/components/EmptyState.vue';
import { formatLongDate } from '@/utils/date';
import { kip, qty, todayISO } from '@/utils/format';

const { t, locale } = useI18n();
const auth = useAuthStore();
const toMessage = useApiError();

const today = todayISO();
const day = ref(today);
const data = ref(null);
const error = ref('');

const longDate = computed(() => formatLongDate(new Date(`${day.value}T12:00:00+07:00`), locale.value));
const money = computed(() => data.value?.money || null);
const washGap = computed(() => (data.value ? data.value.tanks.washed - data.value.tanks.out : 0));
const agentTanks = computed(() => data.value.agents.reduce((s, a) => s + a.tanks, 0));
const agentBonus = computed(() => data.value.agents.reduce((s, a) => s + a.bonus, 0));

watch(day, async (d) => {
  if (!d) return;
  error.value = '';
  data.value = null;
  try {
    data.value = await api(`/reports/dashboard?date=${d}`);
  } catch (err) {
    error.value = toMessage(err);
  }
}, { immediate: true });
</script>

<style scoped>
.page-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--sp-3);
  margin-bottom: var(--sp-6);
}
.head-actions {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  flex-wrap: wrap;
}
.day-input {
  width: 170px;
  flex: none;
}
.kpis {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--sp-3);
  margin-bottom: var(--sp-4);
}
.kpis.wide {
  grid-template-columns: repeat(5, minmax(0, 1fr));
}
.kpi {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--sp-4);
  background: var(--c-surface);
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
  color: inherit;
  text-decoration: none;
  min-width: 0;
}
.kpi-link:hover {
  border-color: var(--c-primary);
}
.kpi-link:focus-visible {
  outline: 2px solid var(--c-primary);
  outline-offset: 1px;
}
.kpi-label {
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
}
.kpi-value {
  font-size: var(--fs-xl);
  font-weight: 600;
  color: var(--c-navy);
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
}
.kpi-sub {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.kpi-sub.warn {
  color: var(--c-warning);
}
.panels {
  display: grid;
  grid-template-columns: 3fr 2fr;
  gap: var(--sp-4);
  align-items: start;
}
.panels.single {
  grid-template-columns: 1fr;
}
.panel-title {
  padding: var(--sp-3) var(--sp-4) 0;
  font-weight: 600;
  color: var(--c-navy);
}
tfoot td {
  font-weight: 600;
  border-top: 1px solid var(--c-border);
}
.acc-icon {
  color: var(--c-primary);
  margin-right: var(--sp-2);
}
@media (max-width: 1280px) {
  .kpis.wide {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (max-width: 960px) {
  .panels {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 600px) {
  .kpis,
  .kpis.wide {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  /* an odd last card takes the full row instead of leaving half a row empty */
  .kpi:last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }
  .kpi-value {
    font-size: var(--fs-lg);
  }
}
</style>
