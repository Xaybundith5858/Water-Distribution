<template>
  <!-- A new expense: from the expenses page and from the simple home (there only what, how much and from where) -->
  <v-dialog :fullscreen="xs" :model-value="modelValue" max-width="560" persistent @update:model-value="close">
    <v-card>
      <DialogHeader :title="t('expenses.new')" :subtitle="brief ? '' : t('dlg.expense')" :icon="ICON.expense" :disabled="saving" @close="close" />
      <v-card-text class="pt-4">
        <v-alert v-if="formError" type="error" density="compact" class="mb-3">{{ formError }}</v-alert>
        <div class="grid-2">
          <DateField v-model="form.expense_date" warn-old :label="req(t('common.date'))" :max="today" :error-messages="check.msg('expense_date')" />
          <v-select v-model="form.category_id" :items="categoryItems" item-title="name" item-value="id" :item-props="categoryProps" :label="req(t('expenses.category'))" :error-messages="check.msg('category_id')" :hint="autoPostedPicked ? t('expenses.autoPostedHint') : ''" persistent-hint :class="{ 'auto-posted': autoPostedPicked }" ref="catField" />
        </div>
        <!-- the first empty required field takes focus: the category on a first expense, the description once one is remembered -->
        <v-text-field v-model="form.description" :label="brief ? t('expenses.descriptionOptional') : req(t('expenses.description'))" :error-messages="check.msg('description')" ref="descField" />
        <!-- what was written for this category before: one tap instead of typing it again -->
        <div v-if="pastTexts.length" class="past-texts">
          <span class="text-muted sub">{{ t('expenses.usedBefore') }}</span>
          <v-chip v-for="d in pastTexts" :key="d" size="small" variant="tonal" color="primary" @click="usePast(d)">{{ d }}</v-chip>
        </div>
        <div class="grid-2">
          <KipField ref="amountField" v-model.number="form.amount" :label="req(t('expenses.amountLak'))" :suffix="t('common.kip')" :error-messages="check.msg('amount', fundsMsg)" />
          <v-select v-model="form.money_account_id" :items="accounts.items.value" item-title="name" item-value="id" :label="req(t('expenses.paidFrom'))" :error-messages="check.msg('money_account_id')" />
          <v-select v-if="!brief" v-model="form.vehicle_id" :items="vehicles.items.value" item-title="plate_no" item-value="id" :label="t('expenses.vehicle')" clearable class="span-2" />
        </div>
        <!-- Almost everything is paid in kip; a foreign currency (caps are bought in baht) is switched on when needed -->
        <v-switch v-if="!brief" :model-value="form.currency !== 'LAK'" :label="t('expenses.paidForeign')" color="primary" density="compact" hide-details class="mb-2" @update:model-value="form.currency = $event ? 'THB' : 'LAK'" />
        <div v-if="form.currency !== 'LAK'" class="grid-2">
          <v-select v-model="form.currency" :items="['THB', 'USD']" :label="t('expenses.currency')" />
          <v-text-field v-model="form.foreign_amount" :label="req(t('expenses.foreignAmount'))" :suffix="form.currency" :error-messages="check.msg('foreign_amount')" />
        </div>
        <v-btn v-if="brief" variant="text" size="small" append-icon="mdi-chevron-down" @click="more = true">{{ t('common.moreFields') }}</v-btn>
      </v-card-text>
      <v-card-actions>
        <span class="req-note">{{ t('check.requiredNote') }}</span>
        <v-spacer />
        <v-btn variant="text" :disabled="saving" @click="close">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(trySave)">{{ t('common.save') }}</v-btn>
      </v-card-actions>
      <RiskDialog ref="risk" />
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDisplay } from 'vuetify';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useSimpleStore } from '@/stores/simple';
import { useApiError } from '@/composables/useApiError';
import { useFunds } from '@/composables/useFunds';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import { useLookup } from '@/composables/useLookups';
import { accountToPayFrom } from '@/utils/accounts';
import { AUTO_POSTED, sortCategories } from '@/utils/expenseCategories';
import { kip, req, shortDate, todayISO } from '@/utils/format';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import DialogHeader from '@/components/DialogHeader.vue';
import KipField from '@/components/KipField.vue';
import RiskDialog from '@/components/RiskDialog.vue';
import { useRisks } from '@/composables/useRisks';

const props = defineProps({ modelValue: Boolean });
const emit = defineEmits(['update:modelValue', 'saved']);
const { t } = useI18n();
const { xs } = useDisplay(); // data-entry dialogs fill a phone screen, like the sale and wash forms
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const simple = useSimpleStore();
const more = ref(false);
const brief = computed(() => simple.on && !more.value);
const categories = useLookup('expense-categories');
const accounts = useLookup('money-accounts');
const vehicles = useLookup('vehicles');
const today = todayISO();
// Payroll posts wash pay and salaries itself; they stay pickable for a correction, last and with a note. The simple
// view leaves them out: there wash pay has its own button, and typing it here as well would count it twice.
const categoryItems = computed(() => sortCategories(categories.items.value).filter((c) => !brief.value || !AUTO_POSTED.includes(c.code)));
const categoryProps = (c) => (AUTO_POSTED.includes(c.code) ? { subtitle: t('expenses.autoPosted') } : {});
const autoPostedPicked = computed(() => AUTO_POSTED.includes(categories.items.value.find((c) => c.id === form.category_id)?.code));

// once the dialog is in place: focus the first empty required field (an autofocus attribute was lost in the opening dialog)
const catField = ref(null);
const descField = ref(null);
watch(() => props.modelValue, (open) => {
  if (open) setTimeout(() => (form.category_id ? descField : catField).value?.focus(), 350);
});
const saving = ref(false);
const formError = ref('');
const form = reactive({});
watch(() => props.modelValue, (open) => {
  if (!open) return;
  more.value = false;
  Object.assign(form, { expense_date: today, category_id: lastCategory(), description: '', amount: null, money_account_id: defaultAccount(), currency: 'LAK', foreign_amount: '', vehicle_id: null });
  formError.value = '';
  check.reset();
});
const defaultAccount = () => accountToPayFrom(accounts.items.value, auth.user?.employee?.id ?? null);
// opened before the accounts arrived: picked once they do
watch(() => accounts.items.value.length, () => { if (props.modelValue && !form.money_account_id) form.money_account_id = defaultAccount(); });
// The last few different descriptions typed for the picked category (rows made by payslips and purchases left out)
const amountField = ref(null);
const pastTexts = ref([]);
let pastSeq = 0;
watch(() => [props.modelValue, form.category_id], async ([open, cat]) => {
  pastTexts.value = [];
  const mine = ++pastSeq;
  if (!open || !cat) return;
  try {
    const res = await api(`/expenses?category_id=${cat}&status=ACTIVE&limit=30`);
    if (mine !== pastSeq) return;
    pastTexts.value = [...new Set(res.data.filter((e) => !e.wash_payment_id && !e.payroll_id && !e.purchase_id).map((e) => e.description?.trim()).filter(Boolean))].slice(0, 3);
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
  description: !brief.value && need(form.description),
  amount: wholeNumber(form.amount),
  money_account_id: need(form.money_account_id),
  foreign_amount: form.currency !== 'LAK' && need(form.foreign_amount),
  funds: fundsMsg.value && { text: fundsMsg.value },
}));

// The category used last is offered again (most days it is the same kind of spending); one removed since is dropped
const CAT_KEY = 'expense.lastCategory';
function lastCategory() {
  const id = Number(localStorage.getItem(CAT_KEY));
  return categoryItems.value.some((c) => c.id === id) ? id : null;
}

// Asked before saving: the same category and amount already out that day, wages typed by hand (the wash pay and
// payroll pages record them too), a day far back. A failed look-up stops the save: after a lost reply it may be in.
const risk = ref(null);
const { oldDate } = useRisks();
async function sameExpense() {
  let rows = [];
  try {
    rows = (await api(`/expenses?category_id=${form.category_id}&date_from=${form.expense_date}&date_to=${form.expense_date}&status=ACTIVE&limit=200`)).data;
  } catch (err) {
    if (err.status !== 403) throw err; // may record but not look up the list
  }
  const twin = rows.find((e) => Number(e.amount) === form.amount);
  return twin ? t('risk.sameExpense', { date: shortDate(form.expense_date), amount: kip(twin.amount), what: twin.description, no: twin.expense_no }) : '';
}
async function trySave() {
  saving.value = true;
  formError.value = '';
  let go = false;
  try {
    go = await risk.value.ask([await sameExpense(), autoPostedPicked.value && t('risk.handWages'), oldDate(form.expense_date)]);
  } catch (err) {
    formError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
  if (go) await save();
}

async function save() {
  saving.value = true;
  formError.value = '';
  try {
    const body = { ...form, description: form.description?.trim() || categoryItems.value.find((c) => c.id === form.category_id)?.name, foreign_amount: form.currency === 'LAK' ? undefined : form.foreign_amount };
    const exp = await api('/expenses', { method: 'POST', body });
    localStorage.setItem(CAT_KEY, String(form.category_id));
    emit('update:modelValue', false);
    notify.success(`${t('expenses.saved', { no: exp.expense_no })} · ${kip(exp.amount)} ${t('common.kip')}`);
    emit('saved', exp);
  } catch (err) {
    formError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}

function close() {
  if (!saving.value) emit('update:modelValue', false);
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
</style>
