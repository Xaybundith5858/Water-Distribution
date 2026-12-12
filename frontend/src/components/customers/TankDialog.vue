<template>
  <v-dialog :fullscreen="xs" :model-value="!!customer" max-width="680" scrollable @update:model-value="!$event && $emit('close')">
    <v-card v-if="customer">
      <DialogHeader :title="`${t('tanks.title')} · ${customer.name}`" :icon="ICON.tanks" @close="$emit('close')" />
      <v-card-text>
        <v-alert v-if="error" type="error" density="compact" class="mb-3">{{ error }}</v-alert>
        <v-progress-linear v-if="loading && !data" indeterminate color="primary" />
        <template v-if="data">
          <div class="facts">
            <div class="fact">
              <span class="fact-label">{{ t('tanks.held') }}</span>
              <span class="fact-value num">{{ data.customer.tanks_held }}</span>
            </div>
            <div class="fact">
              <span class="fact-label">{{ t('tanks.depositHeld') }}</span>
              <span class="fact-value num">{{ data.customer.deposit_required || data.customer.deposit_balance ? `${kip(data.customer.deposit_balance)} ${t('common.kip')}` : t('tanks.noDeposit') }}</span>
            </div>
          </div>

          <div v-if="canManage" class="actions">
            <v-btn-toggle v-model="mode" divided variant="outlined" color="primary" density="comfortable">
              <v-btn value="return" prepend-icon="mdi-keyboard-return" :disabled="!data.customer.tanks_held">{{ t('tanks.giveBack') }}</v-btn>
              <v-btn value="adjust" prepend-icon="mdi-pencil-outline">{{ t('tanks.adjust') }}</v-btn>
            </v-btn-toggle>
          </div>

          <div v-if="mode === 'return'" class="panel">
            <p class="text-muted hint">{{ t('tanks.giveBackHint') }}</p>
            <div class="form-row">
              <v-text-field v-model.number="ret.qty" type="number" min="1" :max="data.customer.tanks_held" :label="`${t('tanks.qtyBack')} *`" hide-details="auto" :error-messages="retCheck.msg('qty')" />
              <v-select v-if="refund > 0 && accounts.items.value.length !== 1" v-model="ret.money_account_id" :items="accounts.items.value" item-title="name" item-value="id" :label="`${t('tanks.refundFrom')} *`" :no-data-text="t('payments.noAccount')" hide-details="auto" :error-messages="retCheck.msg('account')" />
              <v-text-field v-model="ret.note" :label="t('common.note')" hide-details="auto" />
            </div>
            <v-alert v-if="refundFundsMsg" type="error" variant="tonal" density="compact" class="mt-3">{{ refundFundsMsg }}</v-alert>
            <div v-if="refund > 0" class="refund">
              <span>{{ t('tanks.refund') }}</span>
              <span class="num">{{ kip(refund) }} {{ t('common.kip') }}</span>
            </div>
            <div class="panel-actions">
              <v-btn color="primary" variant="flat" :loading="saving" @click="retCheck.submit(doReturn)">{{ t('tanks.confirmBack') }}</v-btn>
            </div>
          </div>

          <div v-if="mode === 'adjust'" class="panel">
            <p class="text-muted hint">{{ t('tanks.adjustHint') }}</p>
            <div class="form-row">
              <v-text-field v-model.number="adj.tanks_held" type="number" min="0" :label="`${t('tanks.held')} *`" hide-details="auto" :error-messages="adjCheck.msg('tanks_held')" />
              <KipField
                v-model.number="adj.deposit_balance"
                :label="`${t('tanks.depositHeld')} *`"
                :error-messages="adjCheck.msg('deposit_balance')"
                :suffix="t('common.kip')"
                :readonly="adjLocked"
                :class="{ locked: adjLocked }"
                :prepend-inner-icon="adjLocked ? 'mdi-lock-outline' : undefined"
                :hint="!data.customer.deposit_required ? '' : !data.deposit_rate ? t('tanks.depositNoRate') : adjLocked ? t('tanks.depositLocked', { n: adjCount, rate: kip(data.deposit_rate) }) : t('tanks.depositManual', { rate: kip(data.deposit_rate) })"
                persistent-hint
                hide-details="auto"
              >
                <template v-if="adjFollows" #append-inner>
                  <v-btn v-if="adjLocked" icon="mdi-pencil-outline" size="small" density="comfortable" variant="tonal" color="primary" :aria-label="t('tanks.editDeposit')" :title="t('tanks.editDeposit')" @click="adjTyped = true" />
                  <v-btn v-else icon="mdi-restore" size="small" density="comfortable" variant="text" :aria-label="t('tanks.autoDeposit')" :title="t('tanks.autoDeposit')" @click="adjUseRate" />
                </template>
              </KipField>
              <v-text-field v-model="adj.note" :label="`${t('common.note')} *`" hide-details="auto" :error-messages="adjCheck.msg('note')" />
            </div>
            <div class="panel-actions">
              <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="adjCheck.submit(doAdjust)">{{ t('common.save') }}</v-btn>
            </div>
          </div>

          <div class="section-title">{{ t('tanks.history') }}</div>
          <v-table v-if="historyRows.length" v-card-table density="compact">
            <thead>
              <tr>
                <th>{{ t('common.date') }}</th>
                <th>{{ t('tanks.what') }}</th>
                <!-- the change in tanks held (a swap of full for empty leaves it blank), not the tanks handed over -->
                <th class="num">{{ t('tanks.heldChange') }}</th>
                <th class="num">{{ t('tanks.deposit') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in historyRows" :key="m.key">
                <td class="nowrap">{{ m.billDate ? shortDate(m.billDate) : shortDateTime(m.moved_at) }}</td>
                <td>{{ m.what }} <span class="text-muted">{{ m.ref }}</span></td>
                <td class="num">{{ m.qty ? signed(m.qty) : '' }}</td>
                <td class="num">{{ m.deposit ? signed(m.deposit, true) : '' }}</td>
              </tr>
            </tbody>
          </v-table>
          <p v-else class="text-muted">{{ t('tanks.noHistory') }}</p>
        </template>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { useDisplay } from 'vuetify';
import KipField from '@/components/KipField.vue';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { useFunds } from '@/composables/useFunds';
import { kip, shortDateTime, shortDate, todayISO } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';

// Plant tanks one customer holds: history, giving tanks back (with the deposit refund), and setting
// the counts they had before the system.
const props = defineProps({ customer: { type: Object, default: null } });
const emit = defineEmits(['close', 'changed']);
const { t } = useI18n();
const { xs } = useDisplay(); // data-entry dialogs fill a phone screen, like the sale and wash forms
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const accounts = useLookup('money-accounts');
const canManage = computed(() => auth.can('customers.manage'));

const data = ref(null);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const mode = ref(null);
const ret = reactive({ qty: 1, money_account_id: null, note: '' });
const adj = reactive({ tanks_held: 0, deposit_balance: 0, note: '' });
// For deposit customers the deposit is locked to tanks x rate; "edit" unlocks it for an older rate
const adjTyped = ref(false);
const adjCount = computed(() => (Number.isInteger(adj.tanks_held) && adj.tanks_held > 0 ? adj.tanks_held : 0));
const adjFollows = computed(() => !!data.value?.customer?.deposit_required && !!data.value?.deposit_rate);
const adjLocked = computed(() => adjFollows.value && !adjTyped.value);
function adjFollow() {
  if (adjLocked.value) adj.deposit_balance = adjCount.value * data.value.deposit_rate;
}
function adjUseRate() {
  adjTyped.value = false;
  adjFollow();
}
watch(() => adj.tanks_held, adjFollow);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    data.value = await api(`/customers/${props.customer.id}/tanks`);
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    loading.value = false;
  }
}

function reset() {
  mode.value = null;
  const c = data.value?.customer;
  Object.assign(ret, { qty: 1, money_account_id: accounts.items.value[0]?.id ?? null, note: '' });
  Object.assign(adj, { tanks_held: c?.tanks_held ?? 0, deposit_balance: c?.deposit_balance ?? 0, note: '' });
  retCheck.reset();
  adjCheck.reset();
  // A deposit already held at an older rate opens unlocked, so it is not silently recomputed
  adjTyped.value = !!c && adjFollows.value && c.deposit_balance !== (c.tanks_held || 0) * data.value.deposit_rate;
}

watch(() => props.customer, async (c) => {
  data.value = null;
  if (!c) return;
  await load();
  reset();
});
watch(() => accounts.items.value, (list) => {
  if (!ret.money_account_id) ret.money_account_id = list[0]?.id ?? null;
});

// Same rule as the server: qty x deposit, or everything left when the last tank comes back
const refund = computed(() => {
  const c = data.value?.customer;
  if (!c || !c.deposit_balance || !Number.isInteger(ret.qty) || ret.qty < 1) return 0;
  if (ret.qty >= c.tanks_held) return c.deposit_balance;
  return Math.min(ret.qty * data.value.deposit_rate, c.deposit_balance);
});
const shortOf = useFunds();
const refundFundsMsg = computed(() => (refund.value > 0 ? shortOf(accounts.items.value.find((a) => a.id === ret.money_account_id), refund.value) : ''));
const retCheck = useFormCheck(() => {
  const held = data.value?.customer.tanks_held ?? 0;
  return {
    qty: wholeNumber(ret.qty) || (ret.qty > held && { key: 'max', params: { n: held } }),
    account: refund.value > 0 && need(ret.money_account_id),
    funds: refundFundsMsg.value && { text: refundFundsMsg.value },
  };
});
const adjCheck = useFormCheck(() => ({
  tanks_held: wholeNumber(adj.tanks_held, { min: 0 }),
  deposit_balance: wholeNumber(adj.deposit_balance, { min: 0 }),
  note: need(adj.note),
}));

async function run(path, body) {
  saving.value = true;
  error.value = '';
  try {
    data.value = await api(`/customers/${props.customer.id}/tanks/${path}`, { method: 'POST', body });
    notify.success(t('common.savedNamed', { name: props.customer.name }));
    emit('changed');
    reset();
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}
const doReturn = () => run('return', { qty: ret.qty, money_account_id: refund.value > 0 ? ret.money_account_id : undefined, note: ret.note.trim() || undefined });
const doAdjust = () => run('adjust', { tanks_held: adj.tanks_held, deposit_balance: adj.deposit_balance, note: adj.note.trim() });

const signed = (n, money = false) => `${n > 0 ? '+' : ''}${money ? kip(n) : n}`;
// One bill makes two movements (tanks out, empties back): shown as one line "out 2 · back 2", net in the qty column
const historyRows = computed(() => {
  const out = [];
  for (const m of data.value?.movements || []) {
    const prev = out[out.length - 1];
    const part = `${t(`tanks.type.${m.type}`)} ${Math.abs(m.qty)}`;
    if (m.sale && prev && prev.saleId === m.sale.id) {
      prev.what = m.type === 'OUT' ? `${part} · ${prev.what}` : `${prev.what} · ${part}`; // newest first, so the delivery is read first
      prev.qty += m.qty;
      prev.deposit += m.deposit_amount || 0;
      continue;
    }
    // a bill's tanks are dated by the bill (a back-dated bill is not shown on the day it was typed); a void keeps its own time
    out.push({ key: m.id, order: out.length, saleId: m.sale?.id ?? null, moved_at: m.moved_at, billDate: m.sale && m.type !== 'ADJUST' ? m.sale.sale_date : null, what: m.sale ? part : t(`tanks.type.${m.type}`), ref: m.sale ? m.sale.sale_no : m.note, qty: m.qty, deposit: m.deposit_amount || 0, single: !m.sale });
  }
  // newest first by the date shown (a bill by its bill date, anything else by when it was saved): ordered by save
  // time only, an opening count typed today sat below bills dated weeks earlier
  const day = (r) => r.billDate || todayISO(new Date(r.moved_at));
  return out.sort((a, b) => (day(a) === day(b) ? a.order - b.order : day(a) < day(b) ? 1 : -1));
});
</script>

<style scoped>
.facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--sp-3);
  margin-bottom: var(--sp-4);
}
.fact {
  display: flex;
  flex-direction: column;
  padding: var(--sp-3) var(--sp-4);
  background: var(--c-bg);
  border-radius: var(--r-md);
}
.fact-label {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.fact-value {
  font-size: var(--fs-xl);
  font-weight: 600;
  color: var(--c-navy);
}
.actions {
  margin-bottom: var(--sp-3);
}
.panel {
  padding: var(--sp-3) var(--sp-4);
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
  margin-bottom: var(--sp-4);
}
.hint {
  font-size: var(--fs-xs);
  margin-bottom: var(--sp-3);
}
.locked :deep(.v-field) {
  background: var(--c-bg);
}
.form-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: var(--sp-3);
}
.refund {
  display: flex;
  justify-content: space-between;
  margin-top: var(--sp-3);
  font-weight: 600;
  color: var(--c-navy);
}
.panel-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: var(--sp-3);
}
.nowrap {
  white-space: nowrap;
}
@media (max-width: 600px) {
  .facts {
    grid-template-columns: 1fr;
  }
}
</style>
