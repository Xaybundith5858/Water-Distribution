<template>
  <div>
    <!-- Wash wages not paid yet, per washer: paid whenever the owner pays (hired by the tank, not by the month) -->
    <div class="filter-bar">
      <div class="day-field"><DateField v-model="upTo" :label="t('washPay.upTo')" :max="today" density="compact" hide-details /></div>
      <div class="text-muted sub grow">
        <div>{{ t('washPay.hint') }}</div>
        <div v-if="anySplit">{{ t('washPay.splitNote') }}</div>
      </div>
    </div>
    <ErrorState v-if="error" :message="error" class="ma-4" @retry="load()" />
    <v-data-table :headers="headers" class="compact-cards headline-cards" v-mobile-more="[t('ux.more'), t('common.showLess')]" :items="data?.people || []" :loading="loading" :items-per-page="-1" density="comfortable" hide-default-footer>
      <template #item.nickname="{ item }">
        <div>{{ item.nickname }}</div>
        <div class="text-muted sub">{{ item.code }}</div>
      </template>
      <template #item.days="{ item }">
        <div>{{ item.first_date === item.last_date ? shortDate(item.first_date) : `${shortDate(item.first_date)} – ${shortDate(item.last_date)}` }}</div>
        <div class="text-muted sub">{{ t('washPay.records', { n: item.batches }) }}</div>
      </template>
      <template #item.qty_x100="{ item }"><span class="num">{{ share(item.qty_x100) }}</span></template>
      <!-- what is paid now (whole thousands); the exact wages and the carried kip under it when they differ -->
      <template #item.amount="{ item }">
        <div class="amt-stack">
          <strong class="num">{{ kip(item.pay_amount) }}</strong>
          <span v-if="item.carry_in || item.carry_out" class="text-muted sub num">{{ carryLine(item.amount, item.carry_in, item.carry_out) }}</span>
        </div>
      </template>
      <template #item.actions="{ item }">
        <v-btn v-if="item.pay_amount" size="small" variant="tonal" color="primary" @click="openPay(item)">{{ t('washPay.pay') }}</v-btn>
        <span v-else class="text-muted sub">{{ t('washPay.underUnit') }}</span>
      </template>
      <template #no-data>
        <EmptyState icon="mdi-water-check-outline" :title="t('washPay.emptyTitle')" :body="t('washPay.emptyBody')" />
      </template>
      <template v-if="data?.people.length" #body.append>
        <tr class="foot"><td colspan="3">{{ t('common.total') }}</td><td class="text-end num">{{ kip(data.pay_total) }}</td><td /></tr>
      </template>
    </v-data-table>

    <v-divider />
    <div class="field-label px-4 pt-4 mb-0">{{ t('washPay.history') }}</div>
    <div class="filter-bar">
      <DateField v-model="list.filters.date_from" :label="t('common.from')" density="compact" hide-details />
      <DateField v-model="list.filters.date_to" :label="t('common.to')" density="compact" hide-details />
    </div>
    <ErrorState v-if="list.error.value" :message="list.error.value" class="ma-4" @retry="list.load()" />
    <div v-if="listSum" class="summary-strip" aria-live="polite">
      <span>{{ t('ux.countItems') }}<b>{{ listSum.count.toLocaleString('en-US') }}</b></span>
      <span>{{ t('ux.salesTotal') }}<b>{{ kip(listSum.total) }}</b></span>
      <span v-if="listSum.voided" class="text-muted">{{ t('ux.voidedItems', { n: listSum.voided }) }}</span>
    </div>
    <v-data-table-server
      v-model:page="list.page.value"
      :items-per-page="list.limit"
      :items-per-page-options="[list.limit]"
      :headers="histHeaders"
      :items="list.rows.value"
      :items-length="list.total.value"
      :loading="list.loading.value"
      density="comfortable"
      class="compact-cards headline-cards"
      v-mobile-more="[t('ux.more'), t('common.showLess')]"
    >
      <template #item.paid_at="{ item }">
        <div>{{ shortDate(item.paid_at) }}</div>
        <div class="text-muted sub">{{ item.payment_no }}</div>
      </template>
      <template #item.employee="{ item }">
        <div>{{ item.employee?.nickname }}</div>
        <div class="text-muted sub">{{ t('washPay.upToShort', { date: shortDate(item.up_to) }) }} · {{ share(item.qty_x100) }} {{ t('common.tanks') }}</div>
      </template>
      <template #item.account="{ item }">{{ item.account?.name }}</template>
      <!-- a voided payment is marked at its amount, so there is no status column that stays empty -->
      <template #item.amount="{ item }"><StatusChip v-if="item.status === 'VOID'" value="VOID" class="mr-2" /><span class="num" :class="{ struck: item.status === 'VOID' }">{{ kip(paidOf(item)) }}</span></template>
      <template #item.actions="{ item }">
        <span class="row-acts"><RowAction v-if="item.status === 'ACTIVE'" :icon="ICON.void" :tip="t('common.void')" danger labelled label-on-phone @click="voidTarget = item" /></span>
      </template>
      <template #no-data>
        <EmptyState icon="mdi-history" :title="t('washPay.histEmpty')" :body="t('washPay.histEmptyBody')" />
      </template>
    </v-data-table-server>

    <!-- Pay one washer -->
    <v-dialog v-model="payOpen" max-width="480" persistent>
      <v-card v-if="payRow">
        <DialogHeader :title="t('washPay.payTitle', { name: payRow.nickname })" :subtitle="t('washPay.paySub')" :icon="ICON.payroll" :disabled="saving" @close="payOpen = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="payError" type="error" density="compact" class="mb-3">{{ payError }}</v-alert>
          <div class="lines">
            <div class="line"><span>{{ t('washPay.washed', { n: share(payRow.qty_x100) }) }}</span><span class="text-muted">{{ t('washPay.records', { n: payRow.batches }) }}</span></div>
            <div class="line"><span>{{ t('washPay.wagesLine') }}</span><span class="num">{{ kip(payRow.amount) }}</span></div>
            <div v-if="payRow.carry_in" class="line"><span>+ {{ t('washPay.carryIn') }}</span><span class="num">{{ kip(payRow.carry_in) }}</span></div>
            <div v-if="payRow.carry_out" class="line"><span>− {{ t('washPay.carryOut') }}</span><span class="num">{{ kip(payRow.carry_out) }}</span></div>
            <div class="line total"><span>{{ t('washPay.payNow') }}</span><span class="num">{{ kip(payRow.pay_amount) }} {{ t('common.kip') }}</span></div>
          </div>
          <p class="text-muted sub mb-3">{{ t('washPay.roundNote') }}</p>
          <v-alert v-if="fundsMsg" type="error" variant="tonal" density="compact" class="mb-3">{{ fundsMsg }}</v-alert>
          <div class="grid-2">
            <DateField v-model="form.paid_on" :label="req(t('payroll.paidOn'))" :max="today" :error-messages="check.msg('paid_on')" />
            <v-select v-model="form.money_account_id" :items="accounts.items.value" :item-title="accTitle" item-value="id" :label="req(t('expenses.paidFrom'))" :error-messages="check.msg('money_account_id')" />
          </div>
          <v-text-field v-model="form.note" :label="t('common.note')" />
        </v-card-text>
        <v-card-actions>
          <span class="req-note">{{ t('check.requiredNote') }}</span>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="payOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(pay)">{{ t('washPay.payBtn', { n: kip(payRow.pay_amount) }) }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    <VoidDialog :model-value="!!voidTarget" :title="t('washPay.voidTitle', { no: voidTarget?.payment_no })" :action="doVoid" @update:model-value="!$event && (voidTarget = null)" @done="onVoided" />
  </div>
</template>

<script setup>
import { useAuthStore } from '@/stores/auth';
import { accountForMethod } from '@/utils/accounts';
import { mobileKeep } from '@/utils/mobileCards';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useListSum } from '@/composables/useListSum';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { useFunds } from '@/composables/useFunds';
import { useFormCheck, need } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import DialogHeader from '@/components/DialogHeader.vue';
import DateField from '@/components/DateField.vue';
import RowAction from '@/components/RowAction.vue';
import { ICON } from '@/utils/icons';
import { addDays, isSplit, kip, req, shareTanks as share, shortDate, todayISO } from '@/utils/format';

const emit = defineEmits(['changed']);
const { t } = useI18n();
// The row's sub-line uses the pay dialog's own words: wages + carried in − carried on
const carryLine = (base, cin, cout) => [kip(base), cin ? `+ ${t('washPay.carryInShort')} ${kip(cin)}` : '', cout ? `− ${t('washPay.carryOutShort')} ${kip(cout)}` : ''].filter(Boolean).join(' ');
const notify = useNotifyStore();
const toMessage = useApiError();
const accounts = useLookup('money-accounts');
const accTitle = (a) => (!a ? '' : a.balance == null ? a.name : `${a.name} · ${kip(a.balance)}`);

const today = todayISO();
const upTo = ref(today);
const data = ref(null);
const loading = ref(false);
const error = ref('');
let seq = 0;
async function load() {
  if (!upTo.value) return;
  const mine = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const res = await api(`/wash-pay/unpaid?up_to=${upTo.value}`);
    if (mine === seq) data.value = res;
  } catch (err) {
    if (mine === seq) { data.value = null; error.value = toMessage(err); }
  } finally {
    if (mine === seq) loading.value = false;
  }
}
watch(upTo, load);
onMounted(load);
const anySplit = computed(() => (data.value?.people || []).some((p) => isSplit(p.qty_x100)));
const headers = computed(() => mobileKeep([
  { title: t('payroll.employee'), key: 'nickname', sortable: false },
  { title: t('washPay.days'), key: 'days', sortable: false },
  { title: t('washPay.tanks'), key: 'qty_x100', align: 'end', sortable: false },
  { title: t('washPay.amount'), key: 'amount', align: 'end', sortable: false },
  { title: '', key: 'actions', align: 'end', sortable: false },
], ['nickname', 'days', 'amount'], { amount: 'amount' }));

// Washers are paid every week or two, so the history opens on the last 30 days (a 7-day view would often be empty)
// money that left the account: wages + kip carried in − kip carried to the next payment (whole thousands)
const paidOf = (p) => Number(p.amount) + Number(p.carry_in || 0) - Number(p.carry_out || 0);
const list = useList('/wash-pay', { date_from: addDays(today, -29), date_to: today });

// Strip above the table: every wash payment (void ones not counted)
const listSum = useListSum(list, '/wash-pay', (rows) => {
  const live = rows.filter((r) => r.status !== 'VOID');
  const add = (k) => live.reduce((a, r) => a + Number(r[k] || 0), 0);
  return { count: live.length, voided: rows.length - live.length, total: live.reduce((a, r) => a + paidOf(r), 0) };
});
onMounted(list.load);
const histHeaders = computed(() => mobileKeep([
  { title: t('common.date'), key: 'paid_at', sortable: false },
  { title: t('payroll.employee'), key: 'employee', sortable: false },
  { title: t('expenses.paidFrom'), key: 'account', sortable: false },
  { title: t('common.amount'), key: 'amount', align: 'end', sortable: false },
  { title: '', key: 'actions', align: 'end', sortable: false },
], ['employee', 'paid_at', 'amount'], { amount: 'amount' }));

// Pay: everything unpaid up to the chosen day; the amount shown is sent back so a wash added meanwhile is not paid blind
const payOpen = ref(false);
const payRow = ref(null);
const payError = ref('');
const saving = ref(false);
const form = reactive({});
function openPay(row) {
  payRow.value = row;
  Object.assign(form, { paid_on: today, money_account_id: accountForMethod(accounts.items.value, 'CASH', useAuthStore().user?.employee?.id ?? null), note: '' });
  payError.value = '';
  check.reset();
  payOpen.value = true;
}
const shortOf = useFunds();
const fundsMsg = computed(() => (payRow.value ? shortOf(accounts.items.value.find((a) => a.id === form.money_account_id), payRow.value.pay_amount) : ''));
const check = useFormCheck(() => ({
  paid_on: need(form.paid_on),
  money_account_id: need(form.money_account_id),
  funds: fundsMsg.value && { text: fundsMsg.value },
}));
async function pay() {
  saving.value = true;
  payError.value = '';
  try {
    const p = await api('/wash-pay', {
      method: 'POST',
      body: { employee_id: payRow.value.employee_id, money_account_id: form.money_account_id, paid_on: form.paid_on, up_to: upTo.value, expected_amount: payRow.value.pay_amount, note: form.note || undefined },
    });
    payOpen.value = false;
    notify.success(t('washPay.paid', { no: p.payment_no, name: payRow.value.nickname, n: kip(paidOf(p)) }));
    changed();
  } catch (err) {
    payError.value = toMessage(err);
    if (err.code === 'AMOUNT_CHANGED') load();
  } finally {
    saving.value = false;
  }
}

const voidTarget = ref(null);
const doVoid = (reason) => api(`/wash-pay/${voidTarget.value.id}/void`, { method: 'POST', body: { reason } });
function onVoided() {
  voidTarget.value = null;
  notify.success(t('washPay.voided'));
  changed();
}
function changed() {
  load();
  list.load();
  emit('changed');
}
defineExpose({ load: changed });
</script>

<style scoped>
.day-field {
  flex: 0 0 180px;
}
.grow {
  flex: 1 1 200px;
}
.sub {
  font-size: var(--fs-xs);
  line-height: 1.4;
}
.struck {
  text-decoration: line-through;
  color: var(--c-text-muted);
}
.foot td {
  font-weight: 600;
  border-top: 1px solid var(--c-border);
}
.lines {
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
  padding: var(--sp-2) var(--sp-3);
  margin-bottom: var(--sp-3);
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
  color: var(--c-navy);
}
</style>
