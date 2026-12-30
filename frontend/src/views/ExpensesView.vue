<template>
  <div>
    <PageHeader :title="t('nav.expenses')" :subtitle="t('expenses.subtitle')">
      <v-btn v-if="auth.can('expenses.manage')" color="primary" variant="flat" prepend-icon="mdi-plus" @click="formOpen = true">{{ t('expenses.new') }}</v-btn>
      <ExportButton path="/expenses" :filters="list.filters" :name="t('nav.expenses')" :columns="exportCols" />
    </PageHeader>

    <v-card>
      <div class="filter-bar">
        <DateField v-model="list.filters.date_from" :label="t('common.from')" density="compact" hide-details />
        <DateField v-model="list.filters.date_to" :label="t('common.to')" density="compact" hide-details />
        <v-select v-model="list.filters.category_id" :items="categoryItems" item-title="name" item-value="id" :label="t('expenses.category')" density="compact" hide-details clearable />
        <v-select v-model="list.filters.money_account_id" :items="accounts.items.value" item-title="name" item-value="id" :label="t('expenses.paidFrom')" density="compact" hide-details clearable />
        <v-select v-model="list.filters.status" :items="statusItems" :label="t('common.status')" density="compact" hide-details clearable />
      </div>
      <ErrorState v-if="list.error.value" :message="list.error.value" class="ma-4" @retry="list.load()" />
      <div v-if="sum" class="summary-strip" aria-live="polite">
        <span>{{ t('ux.countItems') }}<b>{{ sum.count.toLocaleString('en-US') }}</b></span>
        <span>{{ t('ux.salesTotal') }}<b>{{ kip(sum.total) }}</b></span>
        <span v-if="sum.voided" class="text-muted">{{ t('ux.voidedItems', { n: sum.voided }) }}</span>
      </div>

      <v-data-table-server
        v-model:page="list.page.value"
        :items-per-page="list.limit"
        :items-per-page-options="[list.limit]"
        :headers="headers" v-mobile-more="[t('ux.more'), t('common.showLess')]"
        :items="list.rows.value"
        :items-length="list.total.value"
        :loading="list.loading.value"
        class="compact-cards headline-cards"
        density="comfortable"
      >
        <template #item.expense_date="{ item }">
          <div>{{ shortDate(item.expense_date) }}</div>
          <div class="text-muted sub">{{ item.expense_no }}</div>
        </template>
        <template #item.description="{ item }">
          <div>{{ readableDates(item.description) }}</div>
          <div class="text-muted sub">{{ item.category.name }}</div>
        </template>
        <template #item.account="{ item }">{{ item.account.name }}</template>
        <template #item.amount="{ item }">
          <StatusChip v-if="item.status === 'VOID'" value="VOID" class="mr-2" /><span class="num" :class="{ struck: item.status === 'VOID' }">{{ kip(item.amount) }}</span>
          <div v-if="item.currency !== 'LAK'" class="text-muted sub num">{{ item.foreign_amount }} {{ item.currency }}</div>
        </template>
        <template #item.actions="{ item }">
          <span class="row-acts">
            <!-- An expense made by a payslip, wash payment or purchase is voided there (the server refuses it here) -->
            <!-- says in words that this row lives elsewhere, so it is not mistaken for the void icon of other rows -->
            <v-btn v-if="item.status === 'ACTIVE' && sourceOf(item)" size="small" variant="text" color="primary" append-icon="mdi-open-in-new" :title="t('expenses.voidAtSource', { doc: t(sourceOf(item).label) })" :aria-label="t('expenses.voidAtSource', { doc: t(sourceOf(item).label) })" @click.stop="router.push(sourceOf(item).to)">{{ t('expenses.atSource') }}</v-btn>
            <RowAction v-else-if="item.status === 'ACTIVE' && auth.can('expenses.manage')" :icon="ICON.void" :tip="t('common.void')" danger labelled @click="voidTarget = item" />
          </span>
        </template>
        <template #no-data>
          <EmptyState icon="mdi-receipt-text-outline" :title="t('expenses.emptyTitle')" :body="t('expenses.emptyBody')" />
        </template>
      </v-data-table-server>
    </v-card>

    <ExpenseFormDialog v-model="formOpen" @saved="list.load()" />

    <VoidDialog :model-value="!!voidTarget" :title="t('expenses.voidTitle', { no: voidTarget?.expense_no })" :action="doVoid" @update:model-value="!$event && (voidTarget = null)" @done="onVoided" />
  </div>
</template>

<script setup>
import { mobileKeep } from '@/utils/mobileCards';
import { useRoute, useRouter } from 'vue-router';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useListSum } from '@/composables/useListSum';
import { useLookup } from '@/composables/useLookups';
import { sortCategories } from '@/utils/expenseCategories';
import ExpenseFormDialog from '@/components/expenses/ExpenseFormDialog.vue';
import PageHeader from '@/components/PageHeader.vue';
import ExportButton from '@/components/ExportButton.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import { addDays, kip, readableDates, shortDate, todayISO, dayFromQuery } from '@/utils/format';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import RowAction from '@/components/RowAction.vue';

const { t } = useI18n();
const auth = useAuthStore();
const notify = useNotifyStore();
const categories = useLookup('expense-categories');
const categoryItems = computed(() => sortCategories(categories.items.value));
const accounts = useLookup('money-accounts');

const today = todayISO();
// Opened from a dashboard card: show that one day
const linkDay = dayFromQuery(useRoute().query.date);
const router = useRouter();
// Where an expense that another document made is voided
function sourceOf(e) {
  if (e.wash_payment_id) return { label: 'washPay.tab', to: { name: 'payroll', query: { tab: 'wash' } } };
  if (e.payroll_id) return { label: 'payroll.tabMonth', to: { name: 'payroll', query: { tab: 'month' } } };
  if (e.purchase_id) return { label: 'stock.tabPurchases', to: { name: 'stock', query: { tab: 'purchases' } } };
  return null;
}
const list = useList('/expenses', { date_from: linkDay || addDays(today, -6), date_to: linkDay || today, category_id: null, money_account_id: null, status: null });

// Strip above the table: every expense the filters match (void ones not counted)
const sum = useListSum(list, '/expenses', (rows) => {
  const live = rows.filter((r) => r.status !== 'VOID');
  return { count: live.length, total: live.reduce((a, r) => a + Number(r.amount), 0), voided: rows.length - live.length };
});
onMounted(list.load);

const statusItems = computed(() => ['ACTIVE', 'VOID'].map((v) => ({ value: v, title: t(`status.${v}`) })));
const exportCols = computed(() => [
  { title: t('common.date'), value: (r) => shortDate(r.expense_date) },
  { title: 'No.', value: (r) => r.expense_no },
  { title: t('expenses.description'), value: (r) => r.description },
  { title: t('expenses.category'), value: (r) => r.category?.name },
  { title: t('expenses.paidFrom'), value: (r) => r.account?.name },
  { title: t('common.amount'), value: (r) => r.amount },
  { title: t('common.status'), value: (r) => t(`status.${r.status}`) },
]);
const headers = computed(() => mobileKeep([
  { title: t('common.date'), key: 'expense_date', sortable: false },
  { title: t('expenses.description'), key: 'description', sortable: false },
  { title: t('expenses.paidFrom'), key: 'account', sortable: false },
  { title: t('common.amount'), key: 'amount', align: 'end', sortable: false },
  { title: '', key: 'actions', align: 'end', sortable: false },
], ['description', 'expense_date', 'account', 'amount'], { amount: 'amount' }));

const formOpen = ref(false);
const voidTarget = ref(null);
const doVoid = (reason) => api(`/expenses/${voidTarget.value.id}/void`, { method: 'POST', body: { reason } });
function onVoided() {
  notify.success(t('common.voided'));
  list.load();
}
</script>

<style scoped>
.sub {
  font-size: var(--fs-xs);
  line-height: 1.4;
}
.struck {
  text-decoration: line-through;
  color: var(--c-text-muted);
}
</style>
