<template>
  <div class="month">
    <PageHeader :title="t('month.title')" :subtitle="t('month.sub')" />
    <div class="pick">
      <v-btn icon="mdi-chevron-left" variant="outlined" size="small" :aria-label="t('month.prev')" @click="step(-1)" />
      <MonthField v-model="month" :label="t('month.label')" :max="thisMonth" density="compact" hide-details />
      <v-btn icon="mdi-chevron-right" variant="outlined" size="small" :aria-label="t('month.next')" :disabled="month >= thisMonth" @click="step(1)" />
    </div>

    <ErrorState v-if="error" :message="error" @retry="load" />
    <v-card v-else-if="!data" class="sheet"><v-skeleton-loader type="list-item-two-line@3" /></v-card>
    <template v-else>
      <v-card class="sheet">
        <div class="line"><span>{{ t('month.sold') }}<small>{{ t('reports.billsN', { n: qty(data.profit.bills) }) }}</small></span><b class="num">{{ kip(data.profit.revenue) }}</b></div>
        <div class="line"><span>− {{ t('month.spent') }}</span><b class="num">{{ kip(data.profit.expenses) }}</b></div>
        <div v-for="c in data.profit.categories" :key="c.category_id" class="line part"><span>{{ c.name }}</span><span class="num">{{ kip(c.amount) }}</span></div>
        <div class="line result" :class="{ loss: data.profit.profit < 0 }"><span>= {{ t(data.profit.profit < 0 ? 'month.loss' : 'month.profit') }}</span><b class="num">{{ kip(data.profit.profit) }} <small>{{ t('common.kip') }}</small></b></div>
        <v-alert v-if="data.washUnpaid" type="warning" density="compact" class="mb-3">{{ t('month.washUnpaid', { n: kip(data.washUnpaid) }) }}</v-alert>
      </v-card>

      <v-card v-if="data.sales" class="sheet">
        <h2>{{ t('month.collect') }}</h2>
        <div class="line"><span>{{ t('month.received') }}<small>{{ t('month.receivedSub') }}</small></span><b class="num">{{ kip(data.sales.received.total) }}</b></div>
        <div class="line"><span>{{ t('month.owing') }}<small>{{ t('month.owingSub') }}</small></span><b class="num" :class="{ warn: data.sales.totals.owing > 0 }">{{ kip(data.sales.totals.owing) }}</b></div>
      </v-card>

      <SplitCard :period="month" :wash-unpaid="data.washUnpaid" @changed="load" />

      <v-card v-if="data.money" class="sheet">
        <h2>{{ t('month.accounts') }} <small>{{ t('month.now') }}</small></h2>
        <div v-for="a in data.money.accounts" :key="a.id" class="line"><span>{{ a.name }}</span><span class="num">{{ kip(a.balance) }}</span></div>
        <div class="line total"><span>{{ t('common.total') }}</span><b class="num">{{ kip(data.money.totals.all) }}</b></div>
      </v-card>
    </template>
  </div>
</template>

<script setup>
// One month on one page for the owner: sold - spent = profit, what is still owed, and the money there is now.
// The same figures as the reports, nothing is worked out here; the investors' split is its own card.
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useApiError } from '@/composables/useApiError';
import { kip, monthISO, qty, todayISO } from '@/utils/format';
import ErrorState from '@/components/ErrorState.vue';
import MonthField from '@/components/MonthField.vue';
import PageHeader from '@/components/PageHeader.vue';
import SplitCard from '@/components/money/SplitCard.vue';

const { t } = useI18n();
const auth = useAuthStore();
const toMessage = useApiError();
const thisMonth = monthISO();
const month = ref(thisMonth);
const data = ref(null);
const error = ref('');

function step(n) {
  const [y, m] = month.value.split('-').map(Number);
  month.value = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

watch(month, () => { data.value = null; });

let seq = 0;
async function load() {
  const mine = ++seq;
  const [y, m] = month.value.split('-').map(Number);
  const from = `${month.value}-01`;
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const today = todayISO();
  error.value = '';
  try {
    const [profit, sales, money, wash] = await Promise.all([
      api(`/reports/profit?date_from=${from}&date_to=${to}`),
      auth.can('reports.view') ? api(`/reports/sales-summary?date_from=${from}&date_to=${to}`) : null,
      auth.can('money.view') ? api('/money/summary') : null,
      auth.can('payroll.manage') ? api(`/wash-pay/unpaid?up_to=${to > today ? today : to}`) : null,
    ]);
    if (mine !== seq) return;
    data.value = { profit, sales, money, washUnpaid: (wash?.people || []).reduce((s, p) => s + Number(p.amount), 0) };
  } catch (err) {
    if (mine === seq) error.value = toMessage(err);
  }
}
watch(month, load, { immediate: true });
</script>

<style scoped>
.month {
  max-width: 640px;
}
.pick {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  max-width: 340px;
  margin-bottom: var(--sp-4);
}
.sheet {
  padding: var(--sp-3) var(--sp-5);
  margin-bottom: var(--sp-4);
}
h2 {
  font-size: var(--fs-lg);
  line-height: var(--lh-lao);
}
.line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-4);
  min-height: 48px;
  font-size: var(--fs-lg);
}
.line .num {
  white-space: nowrap;
}
.line span small {
  display: block;
  font-size: var(--fs-sm);
}
small {
  font-weight: 400;
  color: var(--c-text-muted);
}
.part {
  min-height: 32px;
  padding-left: var(--sp-5);
  font-size: var(--fs-md);
  color: var(--c-text-muted);
}
.result {
  min-height: 64px;
  margin-top: var(--sp-2);
  border-top: 2px solid var(--c-border-strong);
  font-size: 20px;
  font-weight: 600;
  color: var(--c-success-strong);
}
.result.loss {
  color: var(--c-error-strong);
}
.total {
  border-top: 1px solid var(--c-border);
}
.warn {
  color: var(--c-warning-strong);
}
</style>
