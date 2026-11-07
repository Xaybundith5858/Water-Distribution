<template>
  <div>
    <PageHeader :title="t('dashboard.greeting', { name: auth.displayName })" :subtitle="longDate">
      <DateField v-model="day" :max="today" hide-details class="day-input" :aria-label="t('common.date')" />
      <v-btn v-if="day !== today" variant="text" @click="day = today">{{ t('dashboard.today') }}</v-btn>
      <v-btn v-if="auth.can('production.manage')" variant="outlined" prepend-icon="mdi-water-sync" :to="{ name: 'production' }" class="d-none d-md-flex">{{ t('production.new') }}</v-btn>
      <v-btn v-if="auth.can('sales.create')" color="primary" variant="flat" prepend-icon="mdi-plus" :to="{ name: 'sales' }">{{ t('sales.new') }}</v-btn>
    </PageHeader>

    <ErrorState v-if="error" :message="error" class="mb-4" @retry="load(day)" />
    <div v-if="!data && !error" class="kpis wide">
      <v-skeleton-loader v-for="n in 5" :key="n" type="article" class="skel" />
    </div>

    <template v-if="data">
      <div class="kpis" :class="{ wide: money }">
        <KpiCard :label="t('dashboard.tanksOut')" :value="qty(data.tanks.out)" :unit="t('common.tanks')" icon="mdi-truck-outline" tone="info" :empty="!data.tanks.out">
          <template v-if="!data.tanks.bills">{{ t('dashboard.noSales') }}</template>
          <template v-else-if="!data.tanks.out">{{ t('dashboard.bills', { n: data.tanks.bills }) }}</template>
          <template v-else>
            {{ t('dashboard.charged') }} {{ qty(data.tanks.charged) }}
            <template v-if="data.tanks.bonus"> · {{ t('dashboard.bonus') }} {{ qty(data.tanks.bonus) }}</template>
            <template v-if="data.tanks.gift"> · {{ t('dashboard.gift') }} {{ qty(data.tanks.gift) }}</template>
            <template v-if="data.tanks.water"> · {{ t('dashboard.water') }} {{ qty(data.tanks.water) }}</template>
          </template>
        </KpiCard>
        <KpiCard :label="t('dashboard.washed')" :value="qty(data.tanks.washed)" :unit="t('common.tanks')" icon="mdi-water-sync" tone="primary" :empty="!data.tanks.washed">
          <template v-if="!data.tanks.washed && !data.tanks.out">{{ t('dashboard.noWash') }}</template>
          <template v-else-if="washGap === 0">{{ t('dashboard.washMatches') }}</template>
          <span v-else class="warn">{{ t(washGap > 0 ? 'dashboard.washMore' : 'dashboard.washLess', { n: qty(Math.abs(washGap)) }) }}</span>
        </KpiCard>
        <template v-if="money">
          <KpiCard :label="t('dashboard.sales')" :value="kip(money.revenue)" :unit="t('common.kip')" icon="mdi-cash-register" tone="success" :empty="!money.revenue">
            <template v-if="delta">
              <span :class="delta.up ? 'up' : 'down'"><v-icon :icon="delta.up ? 'mdi-arrow-up' : 'mdi-arrow-down'" size="13" />{{ delta.pct }}%</span>
              {{ t('dashboard.vsYesterday', { n: kip(prevMoney.revenue) }) }}
            </template>
            <template v-else>{{ data.tanks.bills ? t('dashboard.bills', { n: data.tanks.bills }) : t('dashboard.noSales') }}</template>
          </KpiCard>
          <KpiCard :label="t('dashboard.received')" :value="kip(money.received_total)" :unit="t('common.kip')" icon="mdi-cash-check" tone="warning" :empty="!money.received_total">
            {{ money.expenses ? t('dashboard.spent', { n: kip(money.expenses) }) : t('dashboard.noSpend') }}
          </KpiCard>
          <KpiCard
            :label="t('dashboard.owing')" :value="kip(money.owing_total)" :unit="t('common.kip')" icon="mdi-account-clock-outline" tone="error"
            :empty="!money.owing_total" :alert="money.owing_total > 0" :to="auth.can('reports.view') ? { name: 'reports', query: { tab: 'receivables' } } : null"
          >
            {{ t('dashboard.owingCustomers', { n: money.owing_customers }) }}
          </KpiCard>
        </template>
      </div>

      <div class="grid" :class="{ single: !trend && !runs }">
        <div v-if="trend || runs" class="col">
        <v-card v-if="trend">
          <div class="card-head">
            <h3>{{ t('dashboard.trendTitle') }}</h3>
            <v-btn-toggle v-model="trendBy" mandatory density="compact" variant="outlined" divided class="seg">
              <v-btn value="revenue" size="small">{{ t('dashboard.sales') }}</v-btn>
              <v-btn value="tanks" size="small">{{ t('dashboard.tanksOut') }}</v-btn>
            </v-btn-toggle>
          </div>
          <div class="chart-wrap">
            <div v-if="!trendMax" class="chart-empty text-muted">{{ t('dashboard.noTrend') }}</div>
            <div class="chart" :class="{ faded: !trendMax }" role="img" :aria-label="t('dashboard.trendTitle')">
              <div v-for="d in trend" :key="d.date" class="bar" :class="{ today: d.date === day, empty: !d.value }">
                <span class="bar-val num">{{ d.value ? (trendBy === 'revenue' ? kip(d.value) : qty(d.value)) : '' }}</span>
                <span class="bar-fill" :style="{ height: `${trendMax ? Math.max((d.value / trendMax) * 100, d.value ? 3 : 0) : 0}%` }" />
                <span class="bar-label">{{ d.date === day ? t('dashboard.today') : d.label }}</span>
              </div>
            </div>
          </div>
        </v-card>

        <v-card v-if="runs">
          <div class="card-head">
            <h3>{{ t('dashboard.deliveryTitle') }}</h3>
            <router-link :to="{ name: 'delivery' }">{{ t('nav.delivery') }}</router-link>
          </div>
          <template v-if="runs.length">
            <div class="dl-stats">
              <div><span class="dl-num num">{{ qty(stops.delivered) }}<span class="dl-of"> / {{ qty(stops.total) }}</span></span><span class="dl-lbl">{{ t('dashboard.stopsDone') }}</span></div>
              <div><span class="dl-num num">{{ qty(stops.pending) }}</span><span class="dl-lbl">{{ t('dashboard.stopsPending') }}</span></div>
              <div><span class="dl-num num" :class="{ warn: stops.skipped }">{{ qty(stops.skipped) }}</span><span class="dl-lbl">{{ t('dashboard.stopsSkipped') }}</span></div>
              <div><span class="dl-num num">{{ qty(loaded) }}</span><span class="dl-lbl">{{ t('dashboard.tanksLoaded') }}</span></div>
            </div>
            <v-progress-linear :model-value="stopsPct" color="primary" height="6" rounded class="dl-bar" :aria-label="t('dashboard.stopsDone')" />
            <v-table density="compact">
              <tbody>
                <tr v-for="r in runs" :key="r.id" class="dl-row" @click="router.push({ name: 'delivery-run', params: { id: r.id } })">
                  <td>{{ r.run_no }}<span class="cell-sub">{{ r.vehicle?.plate_no }} · {{ r.driver?.nickname }} · {{ t(`shift.${r.shift}`) }}</span></td>
                  <td class="num">{{ r.stop_counts.delivered }} / {{ r.stop_counts.total }}</td>
                  <td class="dl-status"><StatusChip :value="r.status" /></td>
                </tr>
              </tbody>
            </v-table>
          </template>
          <EmptyState v-else compact icon="mdi-map-marker-path" :title="t('dashboard.noRuns')" />
        </v-card>
        </div>

        <v-card>
          <div class="card-head">
            <h3>{{ t('dashboard.todo') }}</h3>
            <span v-if="todo.length" class="count-pill">{{ todo.length }}</span>
          </div>
          <ul v-if="todo.length" class="todo">
            <li v-for="item in todoShown" :key="item.key">
              <router-link :to="item.to" class="todo-row">
                <span class="todo-ic" :class="`tone-${item.tone}`"><v-icon :icon="item.icon" size="18" /></span>
                <span class="todo-text">
                  <span class="todo-title">{{ item.title }}</span>
                  <span class="todo-sub">{{ item.sub }}</span>
                </span>
                <v-icon icon="mdi-chevron-right" size="18" class="todo-go" />
              </router-link>
            </li>
          </ul>
          <div v-if="todo.length > TODO_MAX" class="todo-more">
            <v-btn variant="text" size="small" @click="todoAll = !todoAll">{{ todoAll ? t('common.showLess') : t('common.showAll', { n: todo.length }) }}</v-btn>
          </div>
          <EmptyState v-if="!todo.length" compact icon="mdi-check-circle-outline" :title="t('dashboard.todoNone')" />
        </v-card>
      </div>

      <div class="grid" :class="{ single: !money }">
        <v-card>
          <div class="card-head"><h3>{{ t('dashboard.agentsToday') }}</h3></div>
          <v-table v-if="data.agents.length">
            <thead>
              <tr><th>{{ t('sales.customer') }}</th><th>{{ t('sales.shift') }}</th><th class="num">{{ t('common.tanks') }}</th><th class="num">{{ t('dashboard.bonus') }}</th></tr>
            </thead>
            <tbody>
              <tr v-for="a in data.agents" :key="`${a.customer_id}-${a.shift}`">
                <td>{{ a.name }}<span class="cell-sub">{{ a.code }}</span></td>
                <td>{{ t(`shift.${a.shift}`) }}</td>
                <td class="num">{{ qty(a.tanks) }}</td>
                <td class="num">{{ a.bonus ? qty(a.bonus) : '' }}</td>
              </tr>
            </tbody>
            <tfoot v-if="data.agents.length > 1">
              <tr><td colspan="2">{{ t('common.total') }}</td><td class="num">{{ qty(agentTanks) }}</td><td class="num">{{ agentBonus ? qty(agentBonus) : '' }}</td></tr>
            </tfoot>
          </v-table>
          <EmptyState v-else compact icon="mdi-truck-outline" :title="t('dashboard.noAgents')" />
        </v-card>

        <v-card v-if="money">
          <div class="card-head">
            <h3>{{ t('dashboard.receivedBy') }}</h3>
            <router-link v-if="auth.can('money.view')" :to="{ name: 'money' }">{{ t('nav.money') }}</router-link>
          </div>
          <v-table v-if="money.received.length">
            <tbody>
              <tr v-for="r in money.received" :key="r.account_id">
                <td>
                  <span class="acc"><v-icon :icon="r.type === 'CASH' ? 'mdi-cash' : 'mdi-bank-outline'" size="18" :class="r.type === 'CASH' ? 'cash' : 'bank'" />{{ r.name }}</span>
                  <span class="cell-sub">{{ t('dashboard.count', { n: r.count }) }}</span>
                </td>
                <td class="num strong">{{ kip(r.amount) }}</td>
              </tr>
            </tbody>
          </v-table>
          <EmptyState v-else compact icon="mdi-cash-remove" :title="t('dashboard.noReceived')" />
        </v-card>
      </div>

      <v-card v-if="recent">
        <div class="card-head">
          <h3>{{ t('dashboard.recentBills') }}</h3>
          <router-link :to="{ name: 'sales' }">{{ t('dashboard.viewAll') }}</router-link>
        </div>
        <v-table v-if="recent.length">
          <thead>
            <tr>
              <th class="d-none d-sm-table-cell">{{ t('common.date') }}</th><th>{{ t('sales.customer') }}</th><th class="d-none d-sm-table-cell">{{ t('sales.channel') }}</th>
              <th class="num">{{ t('sales.grandTotal') }}</th><th class="num d-none d-sm-table-cell">{{ t('sales.balance') }}</th><th>{{ t('common.status') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in recent" :key="s.id" :class="{ void: s.status === 'VOID' }">
              <td class="d-none d-sm-table-cell">{{ shortDate(s.sale_date) }}<span class="cell-sub">{{ s.sale_no }}</span></td>
              <td>{{ s.customer.name }}<span class="cell-sub d-sm-none">{{ shortDate(s.sale_date) }} · <span class="nowrap">{{ s.sale_no }}</span></span></td>
              <td class="d-none d-sm-table-cell">{{ t(`channel.${s.channel}`) }}</td>
              <td class="num"><span :class="{ struck: s.status === 'VOID' }">{{ kip(s.grand_total) }}</span></td>
              <td class="num d-none d-sm-table-cell owing">{{ s.status !== 'VOID' && s.balance_due ? kip(s.balance_due) : '' }}</td>
              <td><StatusChip :value="s.status === 'VOID' ? 'VOID' : s.payment_status" /></td>
            </tr>
          </tbody>
        </v-table>
        <EmptyState v-else compact icon="mdi-receipt-text-outline" :title="t('dashboard.noBills')" />
      </v-card>
    </template>
  </div>
</template>

<script setup>
import ErrorState from '@/components/ErrorState.vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useApiError } from '@/composables/useApiError';
import PageHeader from '@/components/PageHeader.vue';
import KpiCard from '@/components/KpiCard.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import { formatLongDate } from '@/utils/date';
import { addDays, kip, qty, shortDate, todayISO } from '@/utils/format';
import DateField from '@/components/DateField.vue';

const { t, locale } = useI18n();
const auth = useAuthStore();
const router = useRouter();
const toMessage = useApiError();

const today = todayISO();
const day = ref(today);
const data = ref(null);
const prev = ref(null);
const summary = ref(null);
const receivables = ref(null);
const stock = ref(null);
const recent = ref(null);
const runs = ref(null);
const todoAll = ref(false);
const TODO_MAX = 5;
const error = ref('');
const trendBy = ref('revenue');

const longDate = computed(() => formatLongDate(new Date(`${day.value}T12:00:00+07:00`), locale.value));
const money = computed(() => data.value?.money || null);
const prevMoney = computed(() => prev.value?.money || null);
const washGap = computed(() => (data.value ? data.value.tanks.washed - data.value.tanks.out : 0));
const agentTanks = computed(() => data.value.agents.reduce((s, a) => s + a.tanks, 0));
const agentBonus = computed(() => data.value.agents.reduce((s, a) => s + a.bonus, 0));

// Change against the day before; only when both days had sales, so a first sale is not "+100%"
const delta = computed(() => {
  const now = money.value?.revenue;
  const before = prevMoney.value?.revenue;
  if (!now || !before) return null;
  const pct = Math.round((Math.abs(now - before) * 100) / before);
  return { up: now >= before, pct };
});

// Seven days ending on the chosen day; days without sales are 0, not missing
const trend = computed(() => {
  if (!summary.value) return null;
  const byDate = new Map(summary.value.days.map((d) => [d.date, d]));
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(day.value, i - 6);
    const row = byDate.get(date);
    return { date, label: shortDate(date).slice(0, 5), value: row ? (trendBy.value === 'revenue' ? row.revenue : row.fill_out + row.water_out) : 0 };
  });
});
const trendMax = computed(() => (trend.value ? Math.max(...trend.value.map((d) => d.value)) : 0));

// Delivery runs of the chosen day (void runs left out): stops done of all stops, tanks loaded
const stops = computed(() => (runs.value || []).reduce((a, r) => ({
  total: a.total + r.stop_counts.total - r.stop_counts.carried,
  delivered: a.delivered + r.stop_counts.delivered,
  pending: a.pending + r.stop_counts.pending,
  skipped: a.skipped + r.stop_counts.skipped,
}), { total: 0, delivered: 0, pending: 0, skipped: 0 }));
const loaded = computed(() => (runs.value || []).reduce((a, r) => a + r.qty_loaded, 0));
const stopsPct = computed(() => (stops.value.total ? Math.round((stops.value.delivered * 100) / stops.value.total) : 0));

const todo = computed(() => {
  const items = [];
  if (data.value && washGap.value !== 0 && data.value.tanks.out) {
    items.push({
      key: 'wash', icon: 'mdi-scale-balance', tone: 'info', to: { name: 'production' },
      title: t('dashboard.todoWash', { out: qty(data.value.tanks.out), washed: qty(data.value.tanks.washed) }),
      sub: t(washGap.value > 0 ? 'dashboard.todoWashMore' : 'dashboard.todoWashLess'),
    });
  }
  const overdue = (receivables.value?.customers || []).filter((c) => c.overdue);
  for (const c of overdue.slice(0, 3)) {
    items.push({
      key: `debt-${c.customer_id}`, icon: 'mdi-clock-alert-outline', tone: 'error', to: { name: 'reports', query: { tab: 'receivables' } },
      title: t('dashboard.todoOverdue', { days: c.days_oldest, name: c.name }), sub: t('dashboard.todoOverdueSub', { amount: kip(c.owing), bills: c.open_bills }),
    });
  }
  if (overdue.length > 3) {
    items.push({
      key: 'debt-more', icon: 'mdi-account-multiple-outline', tone: 'error', to: { name: 'reports', query: { tab: 'receivables' } },
      title: t('dashboard.moreOverdue', { n: overdue.length - 3 }), sub: t('dashboard.todoOverdueDays', { n: receivables.value.alert_days }),
    });
  }
  // The plant's own tanks: what is left at the plant after customers and open runs
  const pool = data.value?.plant_tanks;
  if (pool?.low) {
    items.push({
      key: 'plant-tanks', icon: 'mdi-water-alert-outline', tone: 'warning', to: { name: 'reports', query: { tab: 'tanks' } },
      title: t('dashboard.todoTanks'), sub: t('dashboard.todoTanksSub', { n: qty(pool.at_plant), min: qty(pool.min_stock) }),
    });
  }
  // TANK stock is the plant's total tanks, not what is free: the pool above warns for it
  for (const p of (stock.value || []).filter((x) => x.low && x.kind !== 'TANK')) {
    items.push({
      key: `stock-${p.id}`, icon: 'mdi-package-variant', tone: 'warning', to: { name: 'stock' },
      title: t('dashboard.todoLow', { name: p.name }), sub: t('dashboard.todoLowSub', { qty: `${qty(p.stock_qty)} ${p.unit}`, min: qty(p.min_stock) }),
    });
  }
  return items;
});
const todoShown = computed(() => (todoAll.value ? todo.value : todo.value.slice(0, TODO_MAX)));

async function load(d) {
  error.value = '';
  data.value = null;
  const can = (p) => auth.can(p);
  const calls = [
    api(`/reports/dashboard?date=${d}`),
    api(`/reports/dashboard?date=${addDays(d, -1)}`),
    can('reports.view') ? api(`/reports/sales-summary?date_from=${addDays(d, -6)}&date_to=${d}`) : null,
    can('reports.view') ? api('/reports/receivables') : null,
    can('stock.view') ? api('/stock') : null,
    can('sales.view') ? api('/sales?page=1&limit=6') : null,
    can('delivery.view') ? api(`/delivery/runs?page=1&limit=20&date_from=${d}&date_to=${d}`) : null,
  ];
  const [main, before, sum, rec, st, sales, dl] = await Promise.allSettled(calls);
  if (day.value !== d) return; // the user picked another day meanwhile
  const value = (r) => (r.status === 'fulfilled' ? r.value : null);
  const failed = [main, before, sum, rec, st, sales, dl].find((r) => r.status === 'rejected');
  if (failed) error.value = toMessage(failed.reason);
  prev.value = value(before);
  summary.value = value(sum);
  receivables.value = value(rec);
  stock.value = value(st)?.data ?? null;
  recent.value = value(sales)?.data ?? null;
  runs.value = value(dl)?.data?.filter((r) => r.status !== 'VOID') ?? null;
  data.value = value(main);
}

watch(day, (d) => d && load(d), { immediate: true });
</script>

<style scoped>
.day-input {
  width: 160px;
  flex: none;
}
.kpis {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--sp-4);
  margin-bottom: var(--sp-4);
}
.kpis.wide {
  grid-template-columns: repeat(5, minmax(0, 1fr));
}
.skel {
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
}
.grid {
  display: grid;
  grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr);
  gap: var(--sp-4);
  margin-bottom: var(--sp-4);
  align-items: start;
}
.grid.single {
  grid-template-columns: minmax(0, 1fr);
}
.col {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
  min-width: 0;
}
.dl-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--sp-3);
  padding: var(--sp-4) var(--sp-5) var(--sp-3);
}
.dl-stats > div {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.dl-num {
  display: block;
  text-align: left;
  font-size: var(--fs-xl);
  font-weight: 600;
  line-height: 1.2;
}
.dl-num.warn {
  color: var(--c-warning);
}
.dl-of {
  font-size: var(--fs-md);
  font-weight: 400;
  color: var(--c-text-muted);
}
.dl-lbl {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.dl-bar {
  margin: 0 var(--sp-5) var(--sp-3);
  width: auto;
}
.dl-row {
  cursor: pointer;
}
.dl-status {
  width: 1%;
  white-space: nowrap;
}
.todo-more {
  border-top: 1px solid var(--c-divider);
  padding: var(--sp-1) var(--sp-3);
  text-align: center;
}
.seg {
  height: 30px !important;
  border-color: var(--c-border-strong) !important;
}
.seg .v-btn {
  font-size: var(--fs-xs);
  min-width: 0;
}

/* 7-day bars: plain CSS, no chart library */
.chart-wrap {
  position: relative;
  padding: var(--sp-6) var(--sp-5) var(--sp-4);
}
.chart {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: var(--sp-3);
  height: 210px;
  padding-bottom: 26px;
  background: repeating-linear-gradient(to top, var(--c-divider) 0, var(--c-divider) 1px, transparent 1px, transparent 25%);
  background-size: 100% calc(100% - 26px);
  background-repeat: no-repeat;
}
.chart.faded {
  opacity: 0.5;
}
.chart-empty {
  position: absolute;
  inset: 0 0 26px;
  display: grid;
  place-items: center;
  font-size: var(--fs-sm);
  z-index: 1;
}
.bar {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: stretch;
  min-width: 0;
}
.bar-fill {
  display: block;
  width: 100%;
  max-width: 56px;
  margin: 0 auto;
  border-radius: 6px 6px 0 0;
  background: #7cc4d3;
  transition: height 0.25s ease;
}
.bar.today .bar-fill {
  background: var(--c-primary);
}
.bar-val {
  font-size: 11px;
  font-weight: 600;
  text-align: center;
  color: var(--c-text);
  margin-bottom: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.bar-label {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -26px;
  text-align: center;
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  white-space: nowrap;
}
.bar.today .bar-label {
  color: var(--c-text);
  font-weight: 600;
}

.count-pill {
  font-size: var(--fs-xs);
  font-weight: 600;
  min-width: 22px;
  text-align: center;
  padding: 0 7px;
  border-radius: 99px;
  background: var(--c-warning-soft);
  color: var(--c-warning);
}
.todo {
  list-style: none;
  margin: 0;
  padding: 0;
}
.todo li + li {
  border-top: 1px solid var(--c-divider);
}
.todo-row {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-3) var(--sp-5);
  color: inherit;
  text-decoration: none;
}
.todo-row:hover {
  background: #fafbfc;
}
.todo-row:focus-visible {
  outline: 2px solid var(--c-primary);
  outline-offset: -2px;
}
.todo-ic {
  flex-shrink: 0;
  width: 34px;
  height: 34px;
  border-radius: var(--r-sm);
  display: grid;
  place-items: center;
}
.tone-info { background: var(--c-info-soft); color: var(--c-info); }
.tone-error { background: var(--c-error-soft); color: var(--c-error); }
.tone-warning { background: var(--c-warning-soft); color: var(--c-warning); }
.todo-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.todo-title {
  font-size: var(--fs-sm);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.todo-sub {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.todo-go {
  color: var(--c-text-faint);
}
.acc {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
}
.acc .cash {
  color: var(--c-success);
}
.acc .bank {
  color: var(--c-info);
}
.owing {
  color: var(--c-error);
}
.nowrap {
  white-space: nowrap;
}
.struck {
  text-decoration: line-through;
}
tr.void td {
  color: var(--c-text-faint);
}
/* five cards on medium screens: three on top, two wider below, no empty slot */
@media (max-width: 1280px) {
  .kpis.wide {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
  .kpis.wide > :nth-child(-n + 3) {
    grid-column: span 2;
  }
  .kpis.wide > :nth-child(n + 4) {
    grid-column: span 3;
  }
}
@media (max-width: 960px) {
  .grid,
  .grid.single {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 600px) {
  .kpis,
  .kpis.wide {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--sp-3);
  }
  .kpis.wide > * {
    grid-column: auto !important;
  }
  /* an odd last card takes the full row instead of leaving half a row empty */
  .kpis > :last-child:nth-child(odd) {
    grid-column: 1 / -1 !important;
  }
  .chart-wrap {
    padding: var(--sp-5) var(--sp-3) var(--sp-3);
  }
  .chart {
    gap: var(--sp-1);
  }
  .bar-val {
    display: none;
  }
  .todo-row {
    padding: var(--sp-3) var(--sp-4);
  }
  .dl-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    padding: var(--sp-3) var(--sp-4);
  }
  .dl-bar {
    margin: 0 var(--sp-4) var(--sp-3);
  }
}
</style>
