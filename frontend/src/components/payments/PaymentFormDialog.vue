<template>
  <v-dialog :fullscreen="xs" :model-value="modelValue" max-width="720" scrollable persistent @update:model-value="close">
    <v-card>
      <DialogHeader :title="t('payments.new')" :subtitle="t('dlg.payment')" :icon="ICON.payment" :disabled="saving" @close="close" />
      <v-card-text class="pt-4">
        <v-alert v-if="error" type="error" density="compact" class="mb-4">{{ error }}</v-alert>

        <!-- only who owes, the largest debt first: a payment always goes to an unpaid bill -->
        <v-autocomplete
          v-model="form.customer_id"
          :items="customerItems"
          item-title="label"
          item-value="id"
          :item-props="(c) => ({ subtitle: c.balance_due > 0 ? t('payments.owesItem', { n: kip(c.balance_due) }) : t('payments.noDebtItem'), class: c.balance_due > 0 ? 'cust-owes' : 'cust-clear' })"
          :label="req(t('sales.customer'))"
          :autofocus="!customerId"
          :loading="customers.loading.value"
          :hint="!form.customer_id && debtors.length ? t('payments.owingOnly', { n: debtors.length }) : ''"
          persistent-hint
          :error-messages="check.msg('customer_id')"
          class="mb-2"
        >
          <template #no-data>
            <div class="no-debtor">{{ noDebtorText }}</div>
          </template>
        </v-autocomplete>

        <div v-if="customer" class="owed">
          <span class="text-muted">{{ t('payments.owed') }}</span>
          <span class="owed-right">
            <span class="num owed-amount">{{ kip(owed) }} {{ t('common.kip') }}</span>
            <!-- paying in tanks: the same debt counted in tanks at the price the payment will use -->
            <span v-if="owedTanks" class="owed-tanks">{{ owedTanks.rest ? t('payments.owedTanksRest', owedTanks.args) : t('payments.owedTanks', owedTanks.args) }}</span>
          </span>
        </div>
        <!-- opened from one bill: that bill's balance is the figure, and the whole debt stays in view -->
        <div v-if="forBill" class="for-bill" role="status">
          <v-icon icon="mdi-receipt-text-outline" size="18" />
          <span>{{ t('payments.forBill', { no: forBill.sale_no, amount: kip(forBill.balance_due), owed: kip(owed) }) }}</span>
        </div>

        <div class="mb-3">
          <span class="field-label">{{ t('payments.mode') }}</span>
          <v-btn-toggle v-model="mode" mandatory density="comfortable" variant="outlined" divided color="primary">
            <v-btn value="tanks">{{ t('payments.byTanks') }}</v-btn>
            <v-btn value="amount">{{ t('payments.byAmount') }}</v-btn>
          </v-btn-toggle>
        </div>

        <div class="form-grid">
          <div v-if="mode === 'tanks'">
            <v-text-field v-model.number="form.tank_count" type="number" min="1" :label="req(t('payments.tankCount'))" :hint="tankHint" persistent-hint :error-messages="check.msg('tank_count', overMsg)" class="has-hint" />
            <v-btn v-if="owedTanks && owedTanks.n > 0" size="small" variant="tonal" color="primary" prepend-icon="mdi-check-all" class="pay-all" @click="form.tank_count = owedTanks.n">{{ t('payments.payAllTanks', { n: qty(owedTanks.n) }) }}</v-btn>
          </div>
          <div v-else>
            <KipField v-model.number="form.amount" :label="req(t('common.amount'))" :suffix="t('common.kip')" :hint="debtAfterText" persistent-hint :error-messages="check.msg('amount', overMsg)" class="has-hint" />
            <v-btn v-if="customer && owed > 0" size="small" variant="tonal" color="primary" prepend-icon="mdi-check-all" class="pay-all" @click="form.amount = owed">{{ t('pay.payAll', { amount: kip(owed) }) }}</v-btn>
          </div>
          <DateField type="datetime" v-model="form.paid_at" warn-old :label="req(t('payments.paidAt'))" :max="todayISO()" :error-messages="check.msg('paid_at')" />
          <!-- the same cash / transfer buttons as the sale and the delivery stop -->
          <div class="method-cell">
            <span class="field-label">{{ t('payments.method') }}</span>
            <v-btn-toggle v-model="form.method" mandatory divided variant="outlined" color="primary" class="pay-toggle">
              <v-btn value="CASH">{{ t('method.CASH') }}</v-btn>
              <v-btn value="TRANSFER">{{ t('method.TRANSFER') }}</v-btn>
            </v-btn-toggle>
          </div>
          <v-select v-if="accountItems.length !== 1" v-model="form.money_account_id" :items="accountItems" item-title="name" item-value="id" :label="req(t('payments.account'))" :no-data-text="t('payments.noAccount')" :error-messages="check.msg('money_account_id')" />
          <v-text-field v-if="form.method === 'TRANSFER'" v-model="form.transfer_ref" :label="t('payments.transferRef')" />
          <v-text-field v-model="form.note" :label="t('common.note')" />
        </div>

        <template v-if="customer">
          <div class="section-title">{{ t('payments.openBills') }}</div>
          <p class="text-muted hint">{{ forBill ? t('payments.billFirstHint', { no: forBill.sale_no }) : t('payments.fifoHint') }}</p>
          <v-progress-linear v-if="billsLoading" indeterminate color="primary" />
          <v-table v-else-if="bills.length" v-card-table density="compact">
            <thead>
              <tr>
                <th>{{ t('sales.saleNo') }}</th>
                <th>{{ t('common.date') }}</th>
                <th v-if="billTanks" class="num">{{ t('common.tanks') }}</th>
                <th class="num">{{ t('sales.grandTotal') }}</th>
                <th class="num">{{ t('sales.balance') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="b in bills" :key="b.id" :class="{ 'this-bill': forBill && b.id === forBill.id }">
                <td>{{ b.sale_no }}</td>
                <td>{{ shortDate(b.sale_date) }}</td>
                <td v-if="billTanks" class="num">{{ b.tanks?.total ? qty(b.tanks.total) : '' }}</td>
                <td class="num">{{ kip(b.grand_total) }}</td>
                <td class="num card-amt">{{ kip(b.balance_due) }}</td>
              </tr>
            </tbody>
          </v-table>
          <p v-else class="text-muted hint">{{ t('payments.noBills') }}</p>
        </template>
      </v-card-text>
      <v-card-actions>
        <span class="req-note">{{ t('check.requiredNote') }}</span>
        <v-spacer />
        <v-btn variant="text" :disabled="saving" @click="close">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(trySave)">{{ t('common.save') }}</v-btn>
      </v-card-actions>
      <ConfirmMoney v-model="confirming" :title="t('pay.confirmDebtTitle')" :rows="confirmRows" @confirm="save" />
      <RepeatDialog ref="repeat" />
      <RiskDialog ref="risk" />
    </v-card>
  </v-dialog>
</template>

<script setup>
import { useDisplay } from 'vuetify';
import KipField from '@/components/KipField.vue';
import { accountForMethod, accountsFor, fitsMethod } from '@/utils/accounts';
import { useAuthStore } from '@/stores/auth';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import { computed, reactive, ref, watch, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { kip, qty, nowLocalInput, shortDate, req, customerLabel, todayISO } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import ConfirmMoney from '@/components/ConfirmMoney.vue';
import RepeatDialog from '@/components/RepeatDialog.vue';
import RiskDialog from '@/components/RiskDialog.vue';
import { useRisks } from '@/composables/useRisks';

// saleId: opened from one unpaid bill (its detail window): that bill is prefilled and paid first
const props = defineProps({ modelValue: Boolean, customerId: { type: Number, default: null }, saleId: { type: Number, default: null } });
const emit = defineEmits(['update:modelValue', 'saved']);
const { t } = useI18n();
const { xs } = useDisplay(); // data-entry dialogs fill a phone screen, like the sale and wash forms
const toMessage = useApiError();
const customers = useLookup('customers');
const products = useLookup('products', '&active=true');
const accounts = useLookup('money-accounts');

const blank = () => ({ customer_id: props.customerId, tank_count: null, amount: null, paid_at: nowLocalInput(), method: 'CASH', money_account_id: null, transfer_ref: '', note: '' });
const form = reactive(blank());
const mode = ref('amount');
const bills = ref([]);
const billsLoading = ref(false);
const saving = ref(false);
const error = ref('');
const confirming = ref(false);
const repeat = ref(null);
const risk = ref(null);
const { oldDate } = useRisks();

// Only customers who owe, the largest debt on top. The one the form was opened on stays listed even with no debt,
// so the field shows a name and not a bare id.
const debtors = computed(() => customers.items.value.filter((c) => Number(c.balance_due) > 0));
const customerItems = computed(() => customers.items.value
  .filter((c) => Number(c.balance_due) > 0 || c.id === form.customer_id)
  .sort((a, b) => Number(b.balance_due) - Number(a.balance_due) || String(a.code).localeCompare(String(b.code)))
  .map((c) => ({ ...c, label: customerLabel(c) })));
// An empty list says why: still loading, could not load, nobody owes, or this name owes nothing
const noDebtorText = computed(() => {
  if (customers.loading.value) return t('common.loading');
  if (customers.error.value) return toMessage(customers.error.value);
  return debtors.value.length ? t('payments.notOwing') : t('payments.nobodyOwes');
});
const customer = ref(null);
// water tanks on each open bill (sales list API, read only); the column shows only when a bill has tanks
const billTanks = computed(() => bills.value.some((b) => b.tanks?.total));
const owed = computed(() => bills.value.reduce((s, b) => s + b.balance_due, 0));
const forBill = computed(() => (props.saleId && form.customer_id === props.customerId ? bills.value.find((b) => b.id === props.saleId) || null : null));
// Only the accounts this way of paying can go into
const accountItems = computed(() => accountsFor(accounts.items.value, form.method));
// the person logged in: their own cash account is the default for cash
const myEmployee = useAuthStore().user?.employee?.id ?? null;

function onOpen(open) {
  if (!open) return;
  Object.assign(form, blank());
  mode.value = 'amount';
  error.value = '';
  confirming.value = false;
  form.money_account_id = accountForMethod(accountItems.value, form.method, myEmployee);
  check.reset();
  customers.refresh(); // a bill made on another device a moment ago must be in the list too
  loadBills();
}
watch(() => props.modelValue, onOpen);
// a page may open the form (?new=1, ?customer=) before this dialog is mounted: fill it once everything is set up
onMounted(() => onOpen(props.modelValue));
watch(accountItems, (list) => { if (!form.money_account_id) form.money_account_id = accountForMethod(list, form.method, myEmployee); });
// Cash goes to a cash account and a transfer to a bank account, unless the user already picked one that fits
watch(() => form.method, (m) => { if (!fitsMethod(accountItems.value, form.money_account_id, m)) form.money_account_id = accountForMethod(accountItems.value, m, myEmployee); });
watch(() => form.customer_id, loadBills);
// opened on a customer before the customer list has arrived: look them up once it does
watch(() => customers.items.value.length, () => { if (props.modelValue && form.customer_id && !customer.value) loadBills(); });

// Open bills come from the sales list (only the ones this user may see)
async function loadBills() {
  customer.value = customers.items.value.find((c) => c.id === form.customer_id) || null;
  // agents pay for a number of tanks; everyone else usually pays an amount (either can be switched)
  if (customer.value) mode.value = customer.value.category === 'AGENT' ? 'tanks' : 'amount';
  bills.value = [];
  if (!customer.value) return;
  billsLoading.value = true;
  try {
    const res = await api(`/sales?customer_id=${customer.value.id}&status=COMPLETED&limit=200`);
    bills.value = res.data.filter((s) => s.balance_due > 0).sort((a, b) => (a.sale_date === b.sale_date ? a.id - b.id : a.sale_date < b.sale_date ? -1 : 1));
    // opened from a debt (to-do list, debtors report, customer row): the whole debt is the usual payment.
    // Still a typed figure to check: less is a part payment and asks for confirmation as before.
    if (forBill.value) {
      // from a bill: an amount (even for an agent), the bill's balance, not the whole debt
      mode.value = 'amount';
      if (form.amount == null) form.amount = forBill.value.balance_due;
    } else if (props.customerId && form.customer_id === props.customerId && mode.value === 'amount' && form.amount == null && owed.value > 0) form.amount = owed.value;
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    billsLoading.value = false;
  }
}

// Paying by tanks: the API prices them with the first sellable FILL product at the customer's price on that day.
// The same price is read from the sale quote, so the form can show the amount and warn before Save.
const tankPrice = ref(null);
let priceSeq = 0;
async function loadTankPrice() {
  const mine = ++priceSeq;
  tankPrice.value = null;
  const fill = products.items.value.filter((p) => p.kind === 'FILL' && p.is_sellable).sort((a, b) => a.id - b.id)[0];
  if (mode.value !== 'tanks' || !customer.value || !fill || !form.paid_at) return;
  try {
    const q = await api('/sales/quote', { method: 'POST', body: {
      customer_id: customer.value.id, channel: customer.value.category === 'AGENT' ? 'AGENT' : 'WEEKEND',
      sale_date: form.paid_at.slice(0, 10), shift: 'MORNING', items: [{ product_id: fill.id, qty: 1 }],
    } });
    if (mine === priceSeq) tankPrice.value = q.lines[0]?.unit_price || null;
  } catch {
    // No price or no right to quote: the hint stays general and the API checks on Save
    if (mine === priceSeq) tankPrice.value = null;
  }
}
watch([customer, mode, () => form.paid_at?.slice(0, 10), () => products.items.value.length], loadTankPrice);
const tankAmount = computed(() => (tankPrice.value && Number.isInteger(form.tank_count) && form.tank_count > 0 ? form.tank_count * tankPrice.value : null));
// The debt in tanks at that price: whole tanks, and what is left over when the debt does not divide evenly
const owedTanks = computed(() => {
  if (mode.value !== 'tanks' || !tankPrice.value || billsLoading.value || owed.value <= 0) return null;
  const n = Math.floor(owed.value / tankPrice.value);
  const rest = owed.value - n * tankPrice.value;
  return { n, rest, args: { n: qty(n), price: kip(tankPrice.value), rest: kip(rest) } };
});
const tankHint = computed(() => {
  if (tankAmount.value === null) return t('payments.tankHint');
  const base = t('payments.tankAmount', { n: form.tank_count, price: kip(tankPrice.value), amount: kip(tankAmount.value) });
  const left = owed.value - tankAmount.value;
  if (!customer.value || billsLoading.value || left < 0) return base;
  if (left === 0) return `${base} · ${t('pay.debtCleared')}`;
  return `${base} · ${t('payments.tanksLeft', { n: qty(Math.floor(left / tankPrice.value)), amount: kip(left) })}`;
});

// Money beyond the open bills is refused by the API (no prepayment); say so while typing, not after Save
const payingAmount = computed(() => (mode.value === 'tanks' ? tankAmount.value : form.amount));
const overOwed = computed(() => !!customer.value && !billsLoading.value && Number.isInteger(payingAmount.value) && payingAmount.value > owed.value);
const overMsg = computed(() => (overOwed.value ? t('errors.OVERPAYMENT', { owed: kip(owed.value) }) : ''));
// What the customer still owes after this payment, shown while typing and checked once more before Save
const debtAfter = computed(() => (customer.value && !billsLoading.value && Number.isInteger(payingAmount.value) && payingAmount.value > 0 && payingAmount.value <= owed.value
  ? owed.value - payingAmount.value : null));
const debtAfterText = computed(() => {
  if (debtAfter.value === null) return '';
  return debtAfter.value === 0 ? t('pay.debtCleared') : t('pay.debtAfter', { amount: kip(debtAfter.value) });
});
const confirmRows = computed(() => [
  ...(forBill.value ? [{ label: t('payments.billRow', { no: forBill.value.sale_no }), amount: forBill.value.balance_due }] : []),
  { label: t('payments.owed'), amount: owed.value },
  { label: t('pay.taken'), amount: payingAmount.value || 0 },
  { label: t('pay.stillOwed'), amount: debtAfter.value ?? 0, strong: true },
]);
// Money dated before a bill it pays: the day of one of them is wrong, and the money may land in the wrong month
function beforeBill() {
  const day = form.paid_at.slice(0, 10);
  const order = forBill.value ? [forBill.value, ...bills.value.filter((b) => b.id !== forBill.value.id)] : bills.value;
  let left = payingAmount.value || 1; // the price of a tank is not known here: at least the first bill is paid
  for (const b of order) {
    if (left <= 0) return '';
    if (b.sale_date > day) return t('risk.beforeBill', { paid: shortDate(day), no: b.sale_no, date: shortDate(b.sale_date) });
    left -= b.balance_due;
  }
  return '';
}
async function trySave() {
  // already a payment for this customer that day? ask before a second one
  saving.value = true;
  error.value = '';
  try {
    if (!(await risk.value.ask([oldDate(form.paid_at.slice(0, 10)), beforeBill()]))) return;
    if (!(await repeat.value.check('payment', customer.value, form.paid_at.slice(0, 10)))) return;
  } catch (err) {
    error.value = toMessage(err);
    return;
  } finally {
    saving.value = false;
  }
  if (debtAfter.value > 0) confirming.value = true;
  else save();
}
const check = useFormCheck(() => ({
  customer_id: need(form.customer_id),
  [mode.value === 'tanks' ? 'tank_count' : 'amount']: wholeNumber(mode.value === 'tanks' ? form.tank_count : form.amount),
  paid_at: need(form.paid_at),
  money_account_id: need(form.money_account_id) && (accountItems.value.length ? 'required' : 'payments.noAccount'),
  over: overMsg.value && { text: overMsg.value },
}));

// The bill it was opened from is paid first; anything over goes to the other open bills, oldest first
// (the API checks every share against that bill's balance and that the shares add up to the amount)
function billFirst(amount) {
  const order = [forBill.value, ...bills.value.filter((b) => b.id !== forBill.value.id)];
  const out = [];
  let left = amount;
  for (const b of order) {
    if (left <= 0) break;
    const take = Math.min(left, b.balance_due);
    out.push({ sale_id: b.id, amount: take });
    left -= take;
  }
  return out;
}
async function save() {
  saving.value = true;
  error.value = '';
  try {
    const body = {
      customer_id: form.customer_id,
      paid_at: form.paid_at,
      method: form.method,
      money_account_id: form.money_account_id,
      transfer_ref: form.method === 'TRANSFER' ? form.transfer_ref : undefined,
      note: form.note,
      ...(mode.value === 'tanks' ? { tank_count: form.tank_count } : { amount: form.amount }),
      ...(mode.value === 'amount' && forBill.value && { allocations: billFirst(form.amount) }),
    };
    const payment = await api('/payments', { method: 'POST', body });
    emit('saved', payment);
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

<style>
/* the picker's menu is teleported out of the dialog, so these are not scoped */
.cust-owes .v-list-item-subtitle {
  color: rgb(var(--v-theme-warning));
  opacity: 1;
}
.cust-clear .v-list-item-title {
  color: var(--c-text-muted);
}
.no-debtor {
  padding: var(--sp-3) var(--sp-4);
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
}
</style>

<style scoped>
.method-cell {
  margin-bottom: var(--sp-4);
}
.pay-toggle {
  width: 100%;
}
.pay-toggle .v-btn {
  flex: 1 1 0;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 var(--sp-3);
  align-items: start;
}
@media (max-width: 600px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
}
.for-bill {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  margin: calc(-1 * var(--sp-2)) 0 var(--sp-4);
  padding: var(--sp-2) var(--sp-3);
  border-left: 3px solid var(--c-primary);
  background: var(--c-primary-soft);
  border-radius: var(--r-sm, 4px);
  color: var(--c-navy);
  font-size: var(--fs-sm);
}
tr.this-bill td {
  font-weight: 600;
  background: var(--c-primary-soft);
}
.owed {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: var(--sp-3) var(--sp-4);
  background: var(--c-bg);
  border-radius: var(--r-md);
  margin-bottom: var(--sp-4);
}
.owed-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  text-align: right;
}
.owed-tanks {
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
}
.owed-amount {
  font-size: var(--fs-lg);
  font-weight: 600;
  color: var(--c-navy);
}
/* the hint under the field (debt after / tanks × price) can wrap to two lines: keep it clear of the next label */
.has-hint {
  margin-bottom: var(--sp-5);
}
.pay-all {
  margin: calc(-1 * var(--sp-2)) 0 var(--sp-3);
}
.hint {
  font-size: var(--fs-xs);
  margin: 0 0 var(--sp-2);
}
</style>
