<template>
  <div>
    <PageHeader :title="t('nav.payroll')" :subtitle="t('payroll.subtitle')">
      <v-btn color="primary" :variant="tab === 'advances' ? 'flat' : 'outlined'" prepend-icon="mdi-cash-minus" @click="advOpen = true">{{ t('payroll.newAdvance') }}</v-btn>
    </PageHeader>

    <v-card>
      <AppTabs v-model="tab" :label="t('nav.payroll')" :items="[{ value: 'wash', title: t('washPay.tab') }, { value: 'month', title: t('payroll.tabMonth') }, { value: 'advances', title: t('payroll.tabAdvances') }]" />
      <v-divider />

      <v-window v-model="tab">
        <v-window-item value="wash">
          <WashPayTab ref="washTab" @changed="load()" />
        </v-window-item>
        <v-window-item value="month">
          <div class="filter-bar">
            <MonthField v-model="period" :label="t('payroll.period')" :max="thisMonth" density="compact" hide-details />
          </div>
          <!-- The month's totals live inside the month tab, so switching tabs never moves the tab bar -->
          <div v-if="data" class="summary-strip" aria-live="polite">
            <span>{{ t('payroll.gross') }}<b>{{ kip(gross) }}</b></span>
            <span>{{ t('payroll.advances') }}<b>{{ data.totals.advances ? `− ${kip(data.totals.advances)}` : kip(0) }}</b></span>
            <span>{{ t('payroll.toPay') }}<b>{{ kip(toPay) }}</b></span>
            <span v-if="paidNet" class="text-muted">{{ t('payroll.paidSum', { n: kip(paidNet) }) }}</span>
          </div>
          <ErrorState v-if="error" :message="error" class="ma-4" @retry="load()" />
          <v-data-table :headers="headers" class="compact-cards headline-cards" v-mobile-more="[t('ux.more'), t('common.showLess')]" :items="data?.rows || []" :loading="loading" :items-per-page="-1" density="comfortable" hide-default-footer>
            <template #item.nickname="{ item }">
              <div>{{ item.nickname }}</div>
              <div class="text-muted sub">{{ item.code }}</div>
            </template>
            <template #item.wash_amount="{ item }">
              <span class="num">{{ item.wash_amount ? kip(item.wash_amount) : '—' }}</span>
              <div v-if="item.wash_qty_x100" class="text-muted sub num">{{ shareTanks(item.wash_qty_x100) }} {{ t('common.tanks') }}</div>
            </template>
            <template #item.monthly_salary="{ item }">
              <span class="num">{{ item.monthly_salary ? kip(item.monthly_salary) : '—' }}</span>
              <div v-if="item.extra_amount" class="text-muted sub num">+ {{ kip(item.extra_amount) }}</div>
            </template>
            <template #item.advances="{ item }"><span class="num">{{ item.advances ? `− ${kip(item.advances)}` : '—' }}</span></template>
            <!-- paid in whole thousands: the amount paid (or to pay), and the kip carried on when there is some -->
            <template #item.net_amount="{ item }">
              <div class="amt-stack">
                <strong class="num">{{ kip(item.net_amount < 0 ? item.net_amount : item.pay_amount) }}</strong>
                <span v-if="(item.carry_in || item.carry_out) && item.net_amount > 0" class="text-muted sub num">{{ carryLine(item.net_amount, item.carry_in, item.carry_out) }}</span>
              </div>
            </template>
            <template #item.status="{ item }">
              <template v-if="item.payroll">
                <StatusChip value="PAID" />
                <div class="text-muted sub">{{ item.payroll.payroll_no }} · {{ item.payroll.account?.name || '' }}</div>
              </template>
              <StatusChip v-else value="PENDING" :text="t('payroll.unpaid')" />
            </template>
            <template #item.actions="{ item }">
              <span v-if="item.payroll" class="row-acts"><RowAction :icon="ICON.void" :tip="t('common.void')" danger labelled label-on-phone @click="voidTarget = item" /></span>
              <span v-else-if="item.net_amount < 0" class="text-warning sub">{{ t('payroll.overAdvanced') }}</span>
              <!-- Wash pay with no salary or advance is paid on the wash tab, so the same money has one place to pay it -->
              <v-btn v-else-if="washOnly(item)" size="small" variant="tonal" color="primary" append-icon="mdi-arrow-right" @click="tab = 'wash'">{{ t('payroll.payAtWash') }}</v-btn>
              <v-btn v-else size="small" variant="tonal" color="primary" @click="openPay(item)">{{ t('payroll.pay') }}</v-btn>
            </template>
            <template #no-data>
              <EmptyState icon="mdi-account-cash-outline" :title="t('payroll.emptyTitle')" :body="t('payroll.emptyBody')" />
            </template>
          </v-data-table>
        </v-window-item>

        <v-window-item value="advances">
          <div class="filter-bar">
            <v-select v-model="advList.filters.employee_id" :items="employees.items.value" :item-title="empTitle" item-value="id" :label="t('payroll.employee')" density="compact" hide-details clearable />
            <v-switch v-model="advList.filters.open" true-value="true" :false-value="null" :label="t('payroll.openOnly')" color="primary" density="compact" hide-details />
          </div>
          <ErrorState v-if="advList.error.value" :message="advList.error.value" class="ma-4" @retry="advList.load()" />
          <div v-if="listSum" class="summary-strip" aria-live="polite">
            <span>{{ t('ux.countItems') }}<b>{{ listSum.count.toLocaleString('en-US') }}</b></span>
            <span>{{ t('ux.salesTotal') }}<b>{{ kip(listSum.total) }}</b></span>
            <span v-if="listSum.voided" class="text-muted">{{ t('ux.voidedItems', { n: listSum.voided }) }}</span>
          </div>
          <v-data-table-server
            v-model:page="advList.page.value"
            :items-per-page="advList.limit"
            :items-per-page-options="[advList.limit]"
            :headers="advHeaders"
            :items="advList.rows.value"
            :items-length="advList.total.value"
            :loading="advList.loading.value"
            class="compact-cards headline-cards"
            density="comfortable"
          >
            <template #item.advanced_at="{ item }">{{ shortDate(item.advanced_at) }}</template>
            <template #item.employee="{ item }">
              <div>{{ item.employee.nickname }}</div>
              <div v-if="item.note" class="text-muted sub">{{ item.note }}</div>
            </template>
            <template #item.account="{ item }">{{ item.account.name }}</template>
            <template #item.amount="{ item }"><span class="num" :class="{ struck: item.status === 'VOID' }">{{ kip(item.amount) }}</span></template>
            <template #item.status="{ item }">
              <StatusChip v-if="item.status === 'VOID'" value="VOID" />
              <v-chip v-else-if="item.payroll_id" size="small" variant="tonal" color="success">{{ t('payroll.deducted') }}</v-chip>
              <v-chip v-else size="small" variant="tonal" color="warning">{{ t('payroll.open') }}</v-chip>
            </template>
            <template #item.actions="{ item }">
              <span class="row-acts"><RowAction v-if="item.status === 'ACTIVE' && !item.payroll_id" :icon="ICON.void" :tip="t('common.void')" danger labelled label-on-phone @click="advVoidTarget = item" /></span>
            </template>
            <template #no-data>
              <EmptyState icon="mdi-cash-minus" :title="t('payroll.advEmptyTitle')" :body="t('payroll.advEmptyBody')" />
            </template>
          </v-data-table-server>
        </v-window-item>
      </v-window>
    </v-card>

    <!-- Pay one person for the month -->
    <v-dialog v-model="payOpen" max-width="520" persistent>
      <v-card v-if="payRow">
        <DialogHeader :title="t('payroll.payTitle', { name: payRow.nickname, period: shownPeriod })" :subtitle="t('dlg.payrollPay')" :icon="ICON.payroll" :disabled="saving" @close="payOpen = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="payError" type="error" density="compact" class="mb-3">{{ payError }}</v-alert>
          <div class="lines">
            <div v-if="payRow.wash_amount" class="line"><span>{{ t('payroll.wash') }} <span v-if="payRow.wash_qty_x100" class="text-muted">({{ shareTanks(payRow.wash_qty_x100) }} {{ t('common.tanks') }})</span></span><span class="num">{{ kip(payRow.wash_amount) }}</span></div>
            <div v-if="payRow.monthly_salary" class="line"><span>{{ t('payroll.salary') }}</span><span class="num">{{ kip(payRow.monthly_salary) }}</span></div>
            <div v-if="payForm.extra_amount" class="line"><span>{{ t('payroll.extra') }}</span><span class="num">{{ kip(payForm.extra_amount || 0) }}</span></div>
            <div v-if="payRow.advances" class="line"><span>{{ t('payroll.advancesDeducted') }}</span><span class="num">− {{ kip(payRow.advances) }}</span></div>
            <div class="line" :class="{ total: !payRound, bad: payNet < 0 }"><span>{{ t('payroll.net') }}</span><span class="num">{{ kip(payNet) }}</span></div>
            <template v-if="payRound">
              <div v-if="payRow.carry_in" class="line"><span>+ {{ t('washPay.carryIn') }}</span><span class="num">{{ kip(payRow.carry_in) }}</span></div>
              <div v-if="payDue.carryOut" class="line"><span>− {{ t('washPay.carryOut') }}</span><span class="num">{{ kip(payDue.carryOut) }}</span></div>
              <div class="line total"><span>{{ t('washPay.payNow') }}</span><span class="num">{{ kip(payDue.pay) }} {{ t('common.kip') }}</span></div>
            </template>
          </div>
          <p v-if="payRound" class="text-muted sub mb-3">{{ t('washPay.roundNote') }}</p>
          <v-alert v-if="payNet < 0" type="error" variant="tonal" density="compact" class="mb-3">{{ t('errors.ADVANCE_EXCEEDS') }}</v-alert>
          <v-alert v-else-if="payFundsMsg" type="error" variant="tonal" density="compact" class="mb-3">{{ payFundsMsg }}</v-alert>
          <KipField v-model.number="payForm.extra_amount" :label="t('payroll.extra')" :suffix="t('common.kip')" :error-messages="payCheck.msg('extra_amount')" />
          <div class="grid-2">
            <DateField v-model="payForm.paid_on" :label="req(t('payroll.paidOn'))" :max="today" :error-messages="payCheck.msg('paid_on')" />
            <v-select v-if="accounts.items.value.length > 1 && payDue.pay > 0" v-model="payForm.money_account_id" :items="accounts.items.value" :item-title="accTitle" item-value="id" :label="req(t('expenses.paidFrom'))" :error-messages="payCheck.msg('money_account_id')" />
          </div>
          <v-text-field v-model="payForm.note" :label="t('common.note')" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="payOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="payCheck.submit(pay)">{{ t('payroll.payConfirm', { n: kip(payDue.pay) }) }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Advance (ເບີກລ່ວງໜ້າ) -->
    <v-dialog v-model="advOpen" max-width="520" persistent>
      <v-card>
        <DialogHeader :title="t('payroll.newAdvance')" :subtitle="t('dlg.advance')" :icon="ICON.payroll" :disabled="saving" @close="advOpen = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="advError" type="error" density="compact" class="mb-3">{{ advError }}</v-alert>
          <v-select v-model="advForm.employee_id" :items="activeEmployees.items.value" :item-title="empTitle" item-value="id" :label="req(t('payroll.employee'))" :error-messages="advCheck.msg('employee_id')" />
          <div class="grid-2">
            <DateField v-model="advForm.advanced_at" :label="req(t('common.date'))" :max="today" :error-messages="advCheck.msg('advanced_at')" />
            <KipField v-model.number="advForm.amount" :label="req(t('common.amount'))" :suffix="t('common.kip')" :error-messages="advCheck.msg('amount')" />
          </div>
          <v-select v-if="accounts.items.value.length > 1" v-model="advForm.money_account_id" :items="accounts.items.value" :item-title="accTitle" item-value="id" :label="req(t('expenses.paidFrom'))" :error-messages="advCheck.msg('money_account_id')" />
          <v-alert v-if="advFundsMsg" type="error" variant="tonal" density="compact" class="mb-3">{{ advFundsMsg }}</v-alert>
          <v-text-field v-model="advForm.note" :label="t('common.note')" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="advOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="advCheck.submit(saveAdvance)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <VoidDialog :model-value="!!voidTarget" :title="t('payroll.voidTitle', { no: voidTarget?.payroll?.payroll_no })" :action="doVoid" @update:model-value="!$event && (voidTarget = null)" @done="onChanged" />
    <VoidDialog :model-value="!!advVoidTarget" :title="t('payroll.advVoidTitle', { name: advVoidTarget?.employee?.nickname })" :action="doVoidAdvance" @update:model-value="!$event && (advVoidTarget = null)" @done="onChanged" />
  </div>
</template>

<script setup>
import { useAuthStore } from '@/stores/auth';
import { accountForMethod } from '@/utils/accounts';
import KipField from '@/components/KipField.vue';
import { mobileKeep } from '@/utils/mobileCards';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useListSum } from '@/composables/useListSum';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { useFunds } from '@/composables/useFunds';
import PageHeader from '@/components/PageHeader.vue';
import AppTabs from '@/components/AppTabs.vue';
import { useRoute } from 'vue-router';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import { kip, shareTanks, shortDate, todayISO, monthISO, req } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import MonthField from '@/components/MonthField.vue';
import RowAction from '@/components/RowAction.vue';
import WashPayTab from '@/components/payroll/WashPayTab.vue';

// Monthly pay: wash wages + salary + extra − open advances. Paying books the expenses; the account loses the net.
const { t } = useI18n();
// The row's sub-line uses the pay dialog's own words: wages + carried in − carried on
const carryLine = (base, cin, cout) => [kip(base), cin ? `+ ${t('washPay.carryInShort')} ${kip(cin)}` : '', cout ? `− ${t('washPay.carryOutShort')} ${kip(cout)}` : ''].filter(Boolean).join(' ');
const notify = useNotifyStore();
const toMessage = useApiError();
const accounts = useLookup('money-accounts');
const employees = useLookup('employees');
const activeEmployees = useLookup('employees', '&active=true');
const accTitle = (a) => (!a ? '' : a.balance == null ? a.name : `${a.name} · ${kip(a.balance)}`);
const empTitle = (e) => (e ? `${e.nickname} (${e.code})` : '');

const today = todayISO();
const thisMonth = monthISO();
// Washers are paid by the tank whenever the owner pays, so that tab comes first; the month is for salaried staff
// ?tab= opens a tab (links from expenses)
const tab = ref(['wash', 'month', 'advances'].includes(useRoute().query.tab) ? useRoute().query.tab : 'wash');
const washTab = ref(null);
const period = ref(thisMonth);
const shownPeriod = computed(() => `${period.value.slice(5)}/${period.value.slice(0, 4)}`);

const data = ref(null);
const loading = ref(false);
const error = ref('');
let seq = 0;
async function load() {
  if (!/^\d{4}-\d{2}$/.test(period.value || '')) return;
  const mine = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const res = await api(`/payroll?period=${period.value}`);
    if (mine === seq) data.value = res;
  } catch (err) {
    if (mine === seq) { data.value = null; error.value = toMessage(err); }
  } finally {
    if (mine === seq) loading.value = false;
  }
}
watch(period, load);
onMounted(load);

const rows = computed(() => data.value?.rows || []);
const gross = computed(() => rows.value.reduce((s, r) => s + r.wash_amount + r.monthly_salary + r.extra_amount, 0));
const toPay = computed(() => rows.value.filter((r) => !r.payroll && r.net_amount > 0).reduce((s, r) => s + r.pay_amount, 0));
const paidNet = computed(() => rows.value.filter((r) => r.payroll).reduce((s, r) => s + r.pay_amount, 0));

const headers = computed(() => mobileKeep([
  { title: t('payroll.employee'), key: 'nickname', sortable: false },
  { title: t('payroll.wash'), key: 'wash_amount', align: 'end', sortable: false },
  { title: t('payroll.salary'), key: 'monthly_salary', align: 'end', sortable: false },
  { title: t('payroll.advances'), key: 'advances', align: 'end', sortable: false },
  { title: t('payroll.net'), key: 'net_amount', align: 'end', sortable: false },
  { title: t('common.status'), key: 'status', sortable: false },
  { title: '', key: 'actions', align: 'end', sortable: false },
], ['nickname', 'status', 'net_amount'], { amount: 'net_amount' }));

const advList = useList('/payroll/advances', { employee_id: null, open: null });

// Strip above the table: every advance the filters match (void ones not counted)
const listSum = useListSum(advList, '/payroll/advances', (rows) => {
  const live = rows.filter((r) => r.status !== 'VOID');
  const add = (k) => live.reduce((a, r) => a + Number(r[k] || 0), 0);
  return { count: live.length, voided: rows.length - live.length, total: add('amount') };
});
onMounted(advList.load);
const advHeaders = computed(() => mobileKeep([
  { title: t('common.date'), key: 'advanced_at', sortable: false },
  { title: t('payroll.employee'), key: 'employee', sortable: false },
  { title: t('expenses.paidFrom'), key: 'account', sortable: false },
  { title: t('common.amount'), key: 'amount', align: 'end', sortable: false },
  { title: t('common.status'), key: 'status', sortable: false },
  { title: '', key: 'actions', align: 'end', sortable: false },
], ['employee', 'advanced_at', 'amount', 'status'], { amount: 'amount' }));

const saving = ref(false);
// money paid out comes from the logged-in person's own cash, else the central cash box (same rule as receipts)
const oneAccount = () => accountForMethod(accounts.items.value, 'CASH', useAuthStore().user?.employee?.id ?? null);

// Pay
const payOpen = ref(false);
const payRow = ref(null);
const payError = ref('');
const payForm = reactive({});
// Only wash pay this month (no salary, extra or advance to settle): the wash tab pays it
const washOnly = (row) => row.wash_amount > 0 && !row.monthly_salary && !row.extra_amount && !row.advances;
function openPay(row) {
  payRow.value = row;
  Object.assign(payForm, { extra_amount: null, paid_on: today, money_account_id: oneAccount(), note: '' });
  payError.value = '';
  payCheck.reset();
  payOpen.value = true;
}
const payNet = computed(() => (payRow.value ? payRow.value.wash_amount + payRow.value.monthly_salary + (Number(payForm.extra_amount) || 0) - payRow.value.advances : 0));
// Paid in whole thousands: net + the kip carried from the last payment, rounded down; the rest is carried on
const payDue = computed(() => {
  if (!payRow.value || payNet.value <= 0) return { pay: 0, carryOut: payRow.value?.carry_in || 0 };
  const total = payNet.value + (payRow.value.carry_in || 0);
  return { pay: Math.floor(total / 1000) * 1000, carryOut: total % 1000 };
});
const payRound = computed(() => payNet.value > 0 && payDue.value.pay !== payNet.value);
const shortOf = useFunds();
const accountById = (id) => accounts.items.value.find((a) => a.id === id);
const payFundsMsg = computed(() => (payDue.value.pay > 0 ? shortOf(accountById(payForm.money_account_id), payDue.value.pay) : ''));
const advFundsMsg = computed(() => shortOf(accountById(advForm.money_account_id), advForm.amount));
const payCheck = useFormCheck(() => {
  const out = {
    extra_amount: wholeNumber(payForm.extra_amount, { min: 0, required: false }),
    paid_on: need(payForm.paid_on),
    money_account_id: payDue.value.pay > 0 && need(payForm.money_account_id),
  };
  if (!Object.values(out).some(Boolean) && payRow.value) {
    if (payNet.value < 0) out.net = { text: t('errors.ADVANCE_EXCEEDS') };
    else if (payRow.value.wash_amount + payRow.value.monthly_salary + (Number(payForm.extra_amount) || 0) <= 0) out.net = 'totalZero';
    else if (payNet.value > 0 && !payDue.value.pay) out.net = { text: t('errors.UNDER_PAY_UNIT') };
    else if (payFundsMsg.value) out.funds = { text: payFundsMsg.value };
  }
  return out;
});
async function pay() {
  saving.value = true;
  payError.value = '';
  try {
    const body = { employee_id: payRow.value.employee_id, period: period.value, extra_amount: Number(payForm.extra_amount) || 0, paid_on: payForm.paid_on, note: payForm.note || undefined };
    if (payDue.value.pay > 0) body.money_account_id = payForm.money_account_id;
    const p = await api('/payroll/pay', { method: 'POST', body });
    payOpen.value = false;
    notify.success(t('payroll.paid', { no: p.payroll_no }));
    onChanged();
  } catch (err) {
    payError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}

// Advance
const advOpen = ref(false);
const advError = ref('');
const advForm = reactive({});
watch(advOpen, (open) => {
  if (!open) return;
  Object.assign(advForm, { employee_id: null, advanced_at: today, amount: null, money_account_id: oneAccount(), note: '' });
  advError.value = '';
  advCheck.reset();
});
const advCheck = useFormCheck(() => ({
  employee_id: need(advForm.employee_id),
  advanced_at: need(advForm.advanced_at),
  amount: wholeNumber(advForm.amount),
  money_account_id: need(advForm.money_account_id),
  funds: advFundsMsg.value && { text: advFundsMsg.value },
}));
async function saveAdvance() {
  saving.value = true;
  advError.value = '';
  try {
    await api('/payroll/advances', { method: 'POST', body: { ...advForm, note: advForm.note || undefined } });
    advOpen.value = false;
    notify.success(t('payroll.advanceSaved'));
    onChanged();
  } catch (err) {
    advError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}

const voidTarget = ref(null);
const doVoid = (reason) => api(`/payroll/${voidTarget.value.payroll.id}/void`, { method: 'POST', body: { reason } });
const advVoidTarget = ref(null);
const doVoidAdvance = (reason) => api(`/payroll/advances/${advVoidTarget.value.id}/void`, { method: 'POST', body: { reason } });
function onChanged() {
  washTab.value?.load();
  load();
  advList.load();
  accounts.refresh();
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
.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 var(--sp-3);
}
.lines {
  margin-bottom: var(--sp-4);
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
  padding: var(--sp-2) var(--sp-4);
}
.line {
  display: flex;
  justify-content: space-between;
  gap: var(--sp-3);
  padding: var(--sp-1) 0;
}
.line.total {
  border-top: 1px solid var(--c-border);
  margin-top: var(--sp-1);
  padding-top: var(--sp-2);
  font-weight: 600;
}
.line.bad {
  color: rgb(var(--v-theme-error));
}
@media (max-width: 600px) {
  .grid-2 {
    grid-template-columns: 1fr;
  }
}
</style>
