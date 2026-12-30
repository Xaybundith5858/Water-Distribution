<template>
  <div class="simple-home">
    <h1>{{ t('dashboard.greeting', { name: auth.displayName }) }}</h1>

    <div class="jobs">
      <button v-if="auth.can('sales.create')" type="button" :class="['job', { active: picked === 'sell' }]" @click="picked = 'sell'; saleOpen = true">
        <v-icon icon="mdi-water-plus-outline" size="34" /><span>{{ t('simple.sell') }}</span>
      </button>
      <button v-if="auth.can('payments.create')" type="button" :class="['job', { active: picked === 'receive' }]" @click="picked = 'receive'; payOpen = true">
        <v-icon icon="mdi-cash-check" size="34" /><span>{{ t('simple.receive') }}</span>
      </button>
      <button v-if="auth.can('payroll.manage') && auth.can('production.manage')" type="button" :class="['job', { active: picked === 'wash' }]" @click="picked = 'wash'; washOpen = true">
        <v-icon icon="mdi-account-cash-outline" size="34" /><span>{{ t('simple.payWash') }}</span>
      </button>
      <button v-if="auth.can('expenses.manage')" type="button" :class="['job', { active: picked === 'expense' }]" @click="picked = 'expense'; expenseOpen = true">
        <v-icon icon="mdi-receipt-text-outline" size="34" /><span>{{ t('nav.expenses') }}</span>
      </button>
      <router-link v-if="auth.can('customers.view')" :to="{ name: 'customers' }" :class="['job', { active: picked === 'customers' }]" @click="picked = 'customers'">
        <v-icon icon="mdi-account-group-outline" size="34" /><span>{{ t('simple.customers') }}</span>
      </router-link>
    </div>

    <ErrorState v-if="error" :message="error" class="mt-4" @retry="load" />
    <v-card v-if="money" class="today">
      <component :is="r.to ? 'router-link' : 'div'" v-for="r in rows" :key="r.key" :to="r.to" class="today-row">
        <span>{{ r.label }}<small v-if="r.sub">{{ r.sub }}</small></span>
        <b v-if="r.amount !== undefined" class="num">{{ kip(r.amount) }} <small>{{ t('common.kip') }}</small></b>
        <v-icon v-if="r.to" icon="mdi-chevron-right" size="20" />
      </component>
    </v-card>

    <SaleFormDialog v-model="saleOpen" @saved="onSale" @week="load" />
    <PaymentFormDialog v-model="payOpen" @saved="onPaid" />
    <QuickWashPay v-model="washOpen" />
    <ExpenseFormDialog v-model="expenseOpen" />
  </div>
</template>

<script>
import { ref as keep } from 'vue';
// The button used last carries the colour. Kept outside the page so it is still there on coming back to it.
const picked = keep('sell');
</script>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { bonusCapped } from '@/utils/bonusCapped';
import { kip, todayISO } from '@/utils/format';
import ErrorState from '@/components/ErrorState.vue';
import SaleFormDialog from '@/components/sales/SaleFormDialog.vue';
import ExpenseFormDialog from '@/components/expenses/ExpenseFormDialog.vue';
import QuickWashPay from '@/components/payroll/QuickWashPay.vue';
import PaymentFormDialog from '@/components/payments/PaymentFormDialog.vue';

const { t } = useI18n();
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();

const saleOpen = ref(false);
const payOpen = ref(false);
const washOpen = ref(false);
const expenseOpen = ref(false);
const money = ref(null); // null for roles that do not see money
const error = ref('');

const rows = computed(() => {
  const day = todayISO();
  return [
    { key: 'sold', label: t('simple.soldToday'), amount: money.value.revenue, sub: money.value.deposit_today ? t('dashboard.depositToday', { n: kip(money.value.deposit_today) }) : '', to: auth.can('sales.view') ? { name: 'sales', query: { date: day } } : null },
    { key: 'got', label: t('simple.receivedToday'), amount: money.value.received_total, to: auth.can('payments.view') ? { name: 'payments', query: { date: day } } : null },
    { key: 'owed', label: t('simple.owed'), amount: money.value.owing_total, to: auth.can('reports.view') ? { name: 'reports', query: { tab: 'receivables' } } : null },
    ...(auth.can('reports.profit') ? [{ key: 'month', label: t('month.title'), sub: t('month.rowSub'), to: { name: 'month' } }] : []),
  ];
});

async function load() {
  error.value = '';
  try {
    money.value = (await api(`/reports/dashboard?date=${todayISO()}`)).money ?? null;
  } catch (err) {
    error.value = toMessage(err);
  }
}
onMounted(load);

function onSale(sale) {
  notify.success(t('sales.saved', { no: sale.sale_no }));
  bonusCapped(sale);
  load();
}
function onPaid(p) {
  notify.success(t('payments.saved', { no: p.payment_no, amount: kip(p.amount) }));
  load();
}
</script>

<style scoped>
h1 {
  font-size: var(--fs-xl);
  line-height: var(--lh-lao);
  margin-bottom: var(--sp-4);
}
.jobs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--sp-3);
}
.job {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--sp-2);
  min-height: 128px;
  padding: var(--sp-3);
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-md);
  background: var(--c-surface);
  color: var(--c-text);
  font: inherit;
  font-size: 20px;
  line-height: var(--lh-lao);
  text-align: center;
  text-decoration: none;
  cursor: pointer;
}
.job .v-icon {
  color: var(--c-primary);
}
.job.active {
  background: var(--c-primary);
  border-color: var(--c-primary);
  color: #fff;
}
.job.active .v-icon {
  color: #fff;
}
@media (hover: hover) {
  .job:hover {
    background: var(--c-primary-soft);
  }
  .job.active:hover {
    background: var(--c-primary-hover);
  }
}
.job:focus-visible,
.today-row:focus-visible {
  outline: 2px solid var(--c-primary);
  outline-offset: 2px;
}
.today {
  margin-top: var(--sp-5);
  padding: 0 var(--sp-4);
}
.today-row {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  min-height: 56px;
  color: var(--c-text);
  font-size: var(--fs-lg);
  text-decoration: none;
}
.today-row + .today-row {
  border-top: 1px solid var(--c-divider);
}

.today-row b + .v-icon {
  margin-left: 0;
}
.today-row b {
  margin-left: auto;
  white-space: nowrap;
}
.today-row span small {
  display: block;
  font-size: var(--fs-sm);
}
.today-row small {
  font-weight: 400;
  color: var(--c-text-muted);
}
/* two in a row: a fifth button takes the last row whole */
.job:last-child:nth-child(odd) {
  grid-column: 1 / -1;
}
.today-row .v-icon {
  margin-left: auto;
  color: var(--c-text-faint);
}
/* wide screens: use the full width, buttons in one row and figures side by side */
@media (min-width: 960px) {
  .jobs {
    grid-template-columns: none;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr); /* one column per button the role may use */
    gap: var(--sp-4);
  }
  .job:last-child:nth-child(odd) {
    grid-column: auto;
  }
  .job {
    min-height: 168px;
  }
}
@media (min-width: 1280px) {
  .today {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    padding: 0;
  }
  .today-row {
    min-height: 88px;
    padding: var(--sp-3) var(--sp-5);
  }
  .today-row + .today-row {
    border-top: 0;
    border-left: 1px solid var(--c-divider);
  }
}
</style>
