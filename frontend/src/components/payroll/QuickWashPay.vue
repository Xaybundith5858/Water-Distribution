<template>
  <!-- Weekly wash pay in one place (owner, 2026-12-30): the washer keeps the count in a notebook and is paid at the
       end of the week. Records the wash and pays it with the same two calls as the wash and payroll pages. -->
  <v-dialog :model-value="modelValue" max-width="480" :fullscreen="xs" :persistent="saving" @update:model-value="close">
    <v-card>
      <DialogHeader :title="t('simple.payWash')" :icon="ICON.payroll" :disabled="saving" @close="close" />
      <v-card-text class="pt-4">
        <v-alert v-if="error" type="error" density="compact" class="mb-3">{{ error }}</v-alert>
        <v-alert v-if="notice" type="info" variant="tonal" density="compact" class="mb-3">{{ notice }}</v-alert>
        <v-select
          v-model="form.employee_id" :items="employees.items.value" item-title="nickname" item-value="id" :label="req(t('simple.washer'))"
          :no-data-text="t('simple.noWasher')" :disabled="saving" :error-messages="check.msg('employee_id')"
        />
        <p v-if="last" class="text-muted hint">{{ t('simple.lastPaid', { date: shortDate(last.paid_at), tanks: shareTanks(last.qty_x100), n: kip(paidOf(last)) }) }}</p>
        <v-text-field
          v-model.number="form.qty" type="number" min="1" inputmode="numeric" :label="prior ? t('simple.washedMore') : req(t('simple.washedHow'))"
          :suffix="t('common.tanks')" :disabled="saving" :error-messages="check.msg('qty')"
        />

        <div v-if="total > 0" class="sum">
          <div v-if="prior" class="sum-row"><span>{{ t('simple.priorUnpaid', { n: shareTanks(prior.qty_x100) }) }}</span><span class="num">{{ kip(prior.amount) }}</span></div>
          <div v-if="newWage" class="sum-row"><span>{{ qty(form.qty) }} × {{ kip(rate) }}</span><span class="num">{{ kip(newWage) }}</span></div>
          <div v-if="carryIn" class="sum-row"><span>{{ t('washPay.carryInLong') }}</span><span class="num">{{ kip(carryIn) }}</span></div>
          <div class="sum-row grand"><span>{{ t('washPay.payNow') }}</span><span class="num">{{ kip(total) }} {{ t('common.kip') }}</span></div>
        </div>

        <v-select v-model="form.money_account_id" :items="accounts.items.value" :item-title="accTitle" item-value="id" :label="req(t('expenses.paidFrom'))" :no-data-text="t('payments.noAccount')" :disabled="saving" :error-messages="check.msg('money_account_id')" />
        <DateField v-model="form.paid_on" warn-old :label="req(t('payroll.paidOn'))" :max="today" :error-messages="check.msg('paid_on')" />
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" :disabled="saving" @click="close">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(submit)">{{ total > 0 ? t('washPay.payBtn', { n: kip(total) }) : t('washPay.pay') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDisplay } from 'vuetify';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { useFunds } from '@/composables/useFunds';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import { useLookup } from '@/composables/useLookups';
import { accountToPayFrom } from '@/utils/accounts';
import { kip, qty, req, shareTanks, shortDate, todayISO } from '@/utils/format';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import DialogHeader from '@/components/DialogHeader.vue';

const props = defineProps({ modelValue: Boolean });
const emit = defineEmits(['update:modelValue', 'saved']);
const { t } = useI18n();
const { xs } = useDisplay();
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const shortOf = useFunds();
const employees = useLookup('employees');
const accounts = useLookup('money-accounts');
const today = todayISO();
const PAY_UNIT = 1000; // paid in whole thousands, the rest is carried (payCarry.js on the server decides)

const form = reactive({ employee_id: null, qty: null, money_account_id: null, paid_on: today });
const rate = ref(null);
const prior = ref(null); // wash already recorded and not paid yet
const last = ref(null); // their last payment: shows a week already paid before it is paid twice
const error = ref('');
const notice = ref('');
const saving = ref(false);

const accTitle = (a) => (!a ? '' : a.balance == null ? a.name : `${a.name} · ${kip(a.balance)}`);
const paidOf = (p) => Number(p.amount) + Number(p.carry_in || 0) - Number(p.carry_out || 0);
const newWage = computed(() => (Number.isInteger(form.qty) && form.qty > 0 && rate.value ? form.qty * rate.value : 0));
const carryIn = computed(() => Number(prior.value?.carry_in ?? last.value?.carry_out ?? 0));
const total = computed(() => {
  const sum = (prior.value?.amount || 0) + newWage.value;
  return sum ? Math.floor((sum + carryIn.value) / PAY_UNIT) * PAY_UNIT : 0;
});
const funds = computed(() => shortOf(accounts.items.value.find((a) => a.id === form.money_account_id), total.value));

const check = useFormCheck(() => ({
  employee_id: need(form.employee_id),
  qty: (form.qty !== null && form.qty !== '') || !prior.value ? wholeNumber(form.qty) : false,
  money_account_id: need(form.money_account_id) || (funds.value && { text: funds.value }),
  paid_on: need(form.paid_on),
}));

let ask = 0;
async function loadPerson() {
  const mine = ++ask;
  const id = form.employee_id;
  if (!id || !form.paid_on) { prior.value = null; last.value = null; return; }
  const [un, hist] = await Promise.all([
    api(`/wash-pay/unpaid?up_to=${form.paid_on}`),
    api(`/wash-pay?employee_id=${id}&status=ACTIVE&page=1&limit=1`),
  ]);
  if (mine !== ask) return;
  prior.value = un.people.find((p) => p.employee_id === id) || null;
  last.value = hist.data[0] || null;
}
watch(() => [form.employee_id, form.paid_on], () => {
  prior.value = null;
  last.value = null;
  error.value = '';
  notice.value = '';
  loadPerson().catch((err) => { error.value = toMessage(err); });
});

async function loadRate() {
  try {
    // the shop's rate; someone who may not open the settings gets the last wash's rate, and the server's own figure
    // is compared before any money moves
    rate.value = Number(auth.can('settings.manage')
      ? (await api('/settings/company')).wash_rate
      : (await api('/production/batches?page=1&limit=1')).data[0]?.rate) || 0;
    if (!rate.value) error.value = t('simple.noRate');
  } catch (err) {
    error.value = toMessage(err);
  }
}
function onOpen(open) {
  if (!open) return;
  error.value = '';
  notice.value = '';
  prior.value = null;
  last.value = null;
  Object.assign(form, { employee_id: employees.items.value.length === 1 ? employees.items.value[0].id : null, qty: null, money_account_id: null, paid_on: today });
  pickAccount();
  check.reset();
  loadRate();
  if (form.employee_id) loadPerson().catch((err) => { error.value = toMessage(err); });
}
function pickAccount() {
  if (!form.money_account_id) form.money_account_id = accountToPayFrom(accounts.items.value, auth.user?.employee?.id ?? null);
}
watch(() => props.modelValue, onOpen);
watch(() => accounts.items.value.length, () => { if (props.modelValue) pickAccount(); });
onMounted(() => onOpen(props.modelValue));

// Two saves: the wash, then its payment. Whatever fails in between, the wash is never recorded twice:
// each press first reads what is unpaid now, and a figure that differs from the screen stops for another look.
async function submit() {
  if (!rate.value) return loadRate();
  saving.value = true;
  error.value = '';
  notice.value = '';
  const shown = total.value;
  const seen = prior.value?.amount || 0;
  try {
    await loadPerson();
    if ((prior.value?.amount || 0) !== seen) {
      form.qty = null;
      notice.value = t('simple.unpaidChanged');
      return;
    }
    if (newWage.value) {
      await api('/production/batches', {
        method: 'POST',
        // whose tanks is not asked here: none are counted as the plant's own full tanks
        body: { batch_date: form.paid_on, workers: [{ employee_id: form.employee_id, qty: form.qty }], plant_qty: 0, caps_used: 0 },
      });
      form.qty = null;
      await loadPerson();
      notice.value = t('simple.washKept');
    }
    if (prior.value?.pay_amount !== shown) {
      notice.value = t('simple.unpaidChanged');
      return;
    }
    const p = await api('/wash-pay', {
      method: 'POST',
      body: { employee_id: form.employee_id, money_account_id: form.money_account_id, paid_on: form.paid_on, up_to: form.paid_on, expected_amount: shown },
    });
    notify.success(t('washPay.paid', { no: p.payment_no, name: p.employee.nickname, n: kip(paidOf(p)) }));
    emit('saved', p);
    emit('update:modelValue', false);
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}

function close() {
  if (!saving.value) emit('update:modelValue', false);
}
</script>

<style scoped>
.hint {
  margin: calc(-1 * var(--sp-2)) 0 var(--sp-3);
  font-size: var(--fs-sm);
}
.sum {
  margin-bottom: var(--sp-4);
  padding: var(--sp-3) var(--sp-4);
  border-radius: var(--r-md);
  background: var(--c-bg);
}
.sum-row {
  display: flex;
  justify-content: space-between;
  gap: var(--sp-3);
}
.grand {
  font-size: var(--fs-lg);
  font-weight: 600;
  color: var(--c-navy);
}
</style>
