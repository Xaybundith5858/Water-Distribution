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

    <v-dialog :fullscreen="xs" v-model="formOpen" max-width="560" persistent>
      <v-card>
        <DialogHeader :title="t('expenses.new')" :subtitle="t('dlg.expense')" :icon="ICON.expense" :disabled="saving" @close="formOpen = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="formError" type="error" density="compact" class="mb-3">{{ formError }}</v-alert>
          <div class="grid-2">
            <DateField v-model="form.expense_date" :label="req(t('common.date'))" :max="today" :error-messages="check.msg('expense_date')" />
            <v-select v-model="form.category_id" :items="categoryItems" item-title="name" item-value="id" :item-props="categoryProps" :label="req(t('expenses.category'))" :error-messages="check.msg('category_id')" :hint="autoPostedPicked ? t('expenses.autoPostedHint') : ''" persistent-hint :class="{ 'auto-posted': autoPostedPicked }" ref="catField" />
          </div>
          <!-- the first empty required field takes focus: the category on a first expense, the description once one is remembered -->
          <v-text-field v-model="form.description" :label="req(t('expenses.description'))" :error-messages="check.msg('description')" ref="descField" />
          <!-- what was written for this category before: one tap instead of typing it again -->
          <div v-if="pastTexts.length" class="past-texts">
            <span class="text-muted sub">{{ t('expenses.usedBefore') }}</span>
            <v-chip v-for="d in pastTexts" :key="d" size="small" variant="tonal" color="primary" @click="usePast(d)">{{ d }}</v-chip>
          </div>
          <div class="grid-2">
            <KipField ref="amountField" v-model.number="form.amount" :label="req(t('expenses.amountLak'))" :suffix="t('common.kip')" :error-messages="check.msg('amount', fundsMsg)" />
            <v-select v-model="form.money_account_id" :items="accounts.items.value" item-title="name" item-value="id" :label="req(t('expenses.paidFrom'))" :error-messages="check.msg('money_account_id')" />
            <v-select v-model="form.vehicle_id" :items="vehicles.items.value" item-title="plate_no" item-value="id" :label="t('expenses.vehicle')" clearable class="span-2" />
          </div>
          <!-- Almost everything is paid in kip; a foreign currency (caps are bought in baht) is switched on when needed -->
          <v-switch :model-value="form.currency !== 'LAK'" :label="t('expenses.paidForeign')" color="primary" density="compact" hide-details class="mb-2" @update:model-value="form.currency = $event ? 'THB' : 'LAK'" />
          <div v-if="form.currency !== 'LAK'" class="grid-2">
            <v-select v-model="form.currency" :items="['THB', 'USD']" :label="t('expenses.currency')" />
            <v-text-field v-model="form.foreign_amount" :label="req(t('expenses.foreignAmount'))" :suffix="form.currency" :error-messages="check.msg('foreign_amount')" />
          </div>
        </v-card-text>
        <v-card-actions>
          <span class="req-note">{{ t('check.requiredNote') }}</span>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="formOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(save)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <VoidDialog :model-value="!!voidTarget" :title="t('expenses.voidTitle', { no: voidTarget?.expense_no })" :action="doVoid" @update:model-value="!$event && (voidTarget = null)" @done="onVoided" />
  </div>
</template>

<script setup>
import { useDisplay } from 'vuetify';
import { accountForMethod } from '@/utils/accounts';
import KipField from '@/components/KipField.vue';
import { mobileKeep } from '@/utils/mobileCards';
import { useRoute, useRouter } from 'vue-router';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useListSum } from '@/composables/useListSum';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { useFunds } from '@/composables/useFunds';
import PageHeader from '@/components/PageHeader.vue';
import ExportButton from '@/components/ExportButton.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import { addDays, kip, readableDates, shortDate, todayISO, req, dayFromQuery } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import RowAction from '@/components/RowAction.vue';

const { t } = useI18n();
const { xs } = useDisplay(); // data-entry dialogs fill a phone screen, like the sale and wash forms
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const categories = useLookup('expense-categories');
// Payroll posts these itself (wash pay and salaries); they stay pickable for a correction but sit last with a note
const AUTO_POSTED = ['WASH', 'PAYROLL'];
const catRank = (c) => (AUTO_POSTED.includes(c.code) ? 2 : c.code === 'OTHER' ? 1 : 0);
const categoryItems = computed(() => [...categories.items.value]
  .sort((a, b) => catRank(a) - catRank(b) || a.name.localeCompare(b.name, 'lo')));
const categoryProps = (c) => (AUTO_POSTED.includes(c.code) ? { subtitle: t('expenses.autoPosted') } : {});
const autoPostedPicked = computed(() => AUTO_POSTED.includes(categories.items.value.find((c) => c.id === form.category_id)?.code));
const accounts = useLookup('money-accounts');
const vehicles = useLookup('vehicles');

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
// once the dialog is in place: focus the first empty required field (an autofocus attribute was lost in the opening dialog)
const catField = ref(null);
const descField = ref(null);
watch(formOpen, (open) => {
  if (open) setTimeout(() => (form.category_id ? descField : catField).value?.focus(), 350);
});
const saving = ref(false);
const formError = ref('');
const form = reactive({});
watch(formOpen, (open) => {
  if (!open) return;
  Object.assign(form, { expense_date: today, category_id: lastCategory(), description: '', amount: null, money_account_id: accountForMethod(accounts.items.value, 'CASH', auth.user?.employee?.id ?? null), currency: 'LAK', foreign_amount: '', vehicle_id: null });
  formError.value = '';
  check.reset();
});
// The last few different descriptions typed for the picked category (rows made by payslips and purchases left out)
const amountField = ref(null);
const pastTexts = ref([]);
let pastSeq = 0;
watch(() => [formOpen.value, form.category_id], async ([open, cat]) => {
  pastTexts.value = [];
  const mine = ++pastSeq;
  if (!open || !cat) return;
  try {
    const res = await api(`/expenses?category_id=${cat}&status=ACTIVE&limit=30`);
    if (mine !== pastSeq) return;
    pastTexts.value = [...new Set(res.data.filter((e) => !sourceOf(e)).map((e) => e.description?.trim()).filter(Boolean))].slice(0, 3);
  } catch {
    pastTexts.value = []; // only a shortcut: the description can still be typed
  }
});
function usePast(d) {
  form.description = d;
  amountField.value?.$el?.querySelector('input')?.focus();
}
const shortOf = useFunds();
const fundsMsg = computed(() => shortOf(accounts.items.value.find((a) => a.id === form.money_account_id), form.amount));
const check = useFormCheck(() => ({
  expense_date: need(form.expense_date),
  category_id: need(form.category_id),
  description: need(form.description),
  amount: wholeNumber(form.amount),
  money_account_id: need(form.money_account_id),
  foreign_amount: form.currency !== 'LAK' && need(form.foreign_amount),
  funds: fundsMsg.value && { text: fundsMsg.value },
}));

// The category used last is offered again (most days it is the same kind of spending); one removed since is dropped
const CAT_KEY = 'expense.lastCategory';
function lastCategory() {
  const id = Number(localStorage.getItem(CAT_KEY));
  return categories.items.value.some((c) => c.id === id) ? id : null;
}

async function save() {
  saving.value = true;
  formError.value = '';
  try {
    const body = { ...form, foreign_amount: form.currency === 'LAK' ? undefined : form.foreign_amount };
    const exp = await api('/expenses', { method: 'POST', body });
    localStorage.setItem(CAT_KEY, String(form.category_id));
    formOpen.value = false;
    notify.success(`${t('expenses.saved', { no: exp.expense_no })} · ${kip(exp.amount)} ${t('common.kip')}`);
    list.load();
  } catch (err) {
    formError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}

const voidTarget = ref(null);
const doVoid = (reason) => api(`/expenses/${voidTarget.value.id}/void`, { method: 'POST', body: { reason } });
function onVoided() {
  notify.success(t('common.voided'));
  list.load();
}
</script>

<style scoped>
.auto-posted :deep(.v-messages__message) {
  color: var(--c-warning-strong, var(--c-warning));
}
.past-texts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  margin: calc(-1 * var(--sp-2)) 0 var(--sp-3);
}
.past-texts .v-chip {
  max-width: 100%;
}
.sub {
  font-size: var(--fs-xs);
  line-height: 1.4;
}
.struck {
  text-decoration: line-through;
  color: var(--c-text-muted);
}
</style>
