<template>
  <v-dialog :model-value="modelValue" max-width="480" :fullscreen="xs" persistent @update:model-value="close">
    <v-card>
      <DialogHeader :title="t('split.button')" :subtitle="t('split.dialogSub', { month: monthText })" :icon="ICON.payroll" :disabled="saving" @close="close" />
      <v-card-text class="pt-4">
        <v-alert v-if="error" type="error" density="compact" class="mb-3">{{ error }}</v-alert>
        <v-alert v-if="washUnpaid" type="warning" density="compact" class="mb-3">{{ t('split.washUnpaid', { n: kip(washUnpaid) }) }}</v-alert>
        <v-alert v-if="month.period === monthISO()" type="info" variant="tonal" density="compact" class="mb-3">{{ t('split.monthOpen') }}</v-alert>
        <KipField v-model.number="form.amount" :label="req(t('split.amount'))" :suffix="t('common.kip')" :hint="t('split.amountHint', { n: kip(max) })" persistent-hint :disabled="saving" :error-messages="check.msg('amount')" class="mb-4" />

        <div v-for="p in month.partners" :key="p.id" class="who">
          <div class="who-row"><span>{{ p.name }} · {{ percent(p.share_bp) }}</span><b class="num">{{ kip(shares[p.id]) }} {{ t('common.kip') }}</b></div>
        </div>
        <p class="text-muted rest">{{ t(inHand < month.left ? 'split.fromShort' : 'split.from', { n: kip(inHand) }) }}</p>
        <p v-if="rest > 0" class="text-muted rest">{{ t('split.rest', { n: kip(rest) }) }}</p>
        <DateField v-model="form.split_on" :label="req(t('split.on'))" :min="`${month.period}-01`" :max="today" :error-messages="check.msg('split_on')" />
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" :disabled="saving" @click="close">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(submit)">{{ total ? t('split.confirm', { n: kip(total) }) : t('split.button') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDisplay } from 'vuetify';
import { api } from '@/api/http';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import { useLookup } from '@/composables/useLookups';
import { kip, monthISO, req, todayISO } from '@/utils/format';
import { ICON } from '@/utils/icons';
import { UNIT, percent, shareOf } from '@/utils/split';
import DateField from '@/components/DateField.vue';
import DialogHeader from '@/components/DialogHeader.vue';
import KipField from '@/components/KipField.vue';

// month: the figures of GET /profit-splits
const props = defineProps({ modelValue: Boolean, month: { type: Object, required: true }, washUnpaid: { type: Number, default: 0 } });
const emit = defineEmits(['update:modelValue', 'saved', 'stale']);
const { t } = useI18n();
const { xs } = useDisplay();
const notify = useNotifyStore();
const toMessage = useApiError();
const accounts = useLookup('money-accounts');
const today = todayISO();
const form = reactive({ amount: null, split_on: today });
const saving = ref(false);
const error = ref('');

const monthText = computed(() => props.month.period.split('-').reverse().join('/'));
// The server takes the money itself, cash first and then the bank; the form only needs what they hold together
// (accounts not loaded: nothing to warn about here, the server checks)
const inHand = computed(() => (accounts.items.value.length ? accounts.items.value.reduce((s, a) => s + Number(a.balance || 0), 0) : props.month.left));
const max = computed(() => Math.max(0, Math.min(props.month.left, inHand.value)));
const amount = computed(() => (Number.isInteger(form.amount) && form.amount > 0 ? form.amount : 0));
const shares = computed(() => Object.fromEntries(props.month.partners.map((p) => [p.id, shareOf(amount.value, p.share_bp)])));
const total = computed(() => Object.values(shares.value).reduce((s, x) => s + x, 0));
const rest = computed(() => amount.value - total.value);
const check = useFormCheck(() => ({
  amount: wholeNumber(form.amount, { min: UNIT, max: max.value }) || (props.month.partners.some((p) => !shares.value[p.id]) && 'split.tooSmall'),
  split_on: need(form.split_on),
}));

watch(() => props.modelValue, (open) => {
  if (!open) return;
  Object.assign(form, { amount: max.value, split_on: today });
  error.value = '';
  unsure = false;
  lastSeen = props.month.splits[0]?.id ?? null;
  check.reset();
});

// No reply (network) may still have saved: the next press looks first, so the money is never split twice
let unsure = false;
let lastSeen = null;
function done(s) {
  notify.success(t('split.saved', { no: s.split_no, n: kip(s.total) }));
  emit('saved', s);
  emit('update:modelValue', false);
}
async function submit() {
  saving.value = true;
  error.value = '';
  try {
    if (unsure) {
      const now = await api(`/profit-splits?period=${props.month.period}`);
      unsure = false;
      const newest = now.splits[0];
      if (newest && newest.id !== lastSeen) return done(newest);
    }
    const s = await api('/profit-splits', {
      method: 'POST',
      body: {
        period: props.month.period, split_on: form.split_on, amount: form.amount,
        lines: props.month.partners.map((p) => ({ partner_id: p.id, expected_amount: shares.value[p.id] })),
      },
    });
    done(s);
  } catch (err) {
    error.value = toMessage(err);
    if (err.code === 'NETWORK') unsure = true;
    // the month moved under the form: show what the server has now
    if (['SPLIT_OVER', 'SPLIT_NO_MONEY', 'AMOUNT_CHANGED'].includes(err.code)) emit('stale');
  } finally {
    saving.value = false;
  }
}
function close() {
  if (!saving.value) emit('update:modelValue', false);
}
</script>

<style scoped>
.who {
  margin-bottom: var(--sp-2);
}
.who-row {
  display: flex;
  justify-content: space-between;
  gap: var(--sp-3);
  margin-bottom: var(--sp-2);
  font-size: var(--fs-lg);
}
.who-row span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.num {
  white-space: nowrap;
}
.rest {
  margin-bottom: var(--sp-4);
  font-size: var(--fs-sm);
}
</style>
