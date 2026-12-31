<template>
  <v-dialog :model-value="!!stop" max-width="560" scrollable persistent :fullscreen="xs" @update:model-value="close">
    <v-card v-if="stop">
      <DialogHeader :title="t('delivery.deliverTitle', { name: stop.customer.name })" :subtitle="t('dlg.deliver')" :icon="ICON.delivery" :disabled="saving" @close="close" />
      <v-card-text class="pt-3">
        <div class="who text-muted">
          {{ [stop.customer.village, stop.customer.address].filter(Boolean).join(' · ') }}
          <span v-if="stop.customer.balance_due > 0" class="debt">{{ t('delivery.oldDebt', { amount: kip(stop.customer.balance_due) }) }} {{ t('common.kip') }}</span>
        </div>
        <v-alert v-if="error" type="error" density="compact" class="my-3">{{ error }}</v-alert>

        <!-- Main line: the water, with a big stepper for gloves-on use -->
        <div class="water">
          <v-select v-model="water.product_id" :items="waterProducts" item-title="name" item-value="id" :label="t('delivery.water')" hide-details class="water-product" />
          <div class="stepper">
            <v-btn icon="mdi-minus" variant="outlined" :disabled="water.qty <= 1" aria-label="-1" @click="water.qty -= 1" />
            <input v-model.number="water.qty" class="step-input" type="number" min="1" inputmode="numeric" :aria-label="t('sales.qty')" />
            <v-btn icon="mdi-plus" variant="outlined" aria-label="+1" @click="water.qty = (water.qty || 0) + 1" />
          </div>
        </div>
        <div v-if="truckLeft != null && !truckMsg" class="truck">{{ t('delivery.truckLeft', { n: qty(Math.max(0, truckLeft)) }) }}</div>
        <v-alert v-if="truckMsg" type="error" variant="tonal" density="compact" class="mt-2">{{ truckMsg }}<div class="tip">{{ t('delivery.truckShortTip') }}</div>
          <v-btn v-if="truckLeft > 0" variant="flat" color="error" size="small" class="mt-2" @click="giveWhatLeft">{{ t('delivery.giveWhatLeft', { n: qty(truckLeft), rest: qty(water.qty - truckLeft) }) }}</v-btn>
        </v-alert>
        <div class="minor">
          <v-text-field v-if="canDiscount" v-model.number="water.gift_qty" type="number" min="0" :label="t('sales.gift')" density="compact" hide-details="auto" class="gift" :error-messages="check.msg('gift')" />
          <!-- "still owed" only matters when fewer tanks are given than ordered; otherwise it waits behind a link -->
          <v-text-field v-if="showOwed" v-model.number="owed" type="number" min="0" inputmode="numeric" :label="t('delivery.owedField')" :suffix="t('common.tanks')" density="compact" hide-details="auto" class="owed" :error-messages="check.msg('owed')" @update:model-value="owedTouched = true" />
          <v-btn v-else variant="text" size="small" prepend-icon="mdi-plus" class="owed-open" @click="owedOpen = true">{{ t('delivery.owedField') }}</v-btn>
        </div>

        <div v-for="(it, i) in extras" :key="i" class="extra-row">
          <v-select v-model="it.product_id" :items="extraProducts" item-title="name" item-value="id" :label="t('delivery.extras')" hide-details="auto" density="compact" class="extra-product" :error-messages="check.msg(`ep${i}`)" />
          <v-text-field v-model.number="it.qty" type="number" min="1" inputmode="numeric" :label="t('sales.qty')" hide-details="auto" density="compact" class="extra-qty" :error-messages="check.msg(`eq${i}`)" />
          <v-btn icon="mdi-close" variant="text" size="small" :aria-label="t('common.remove')" @click="extras.splice(i, 1)" />
        </div>
        <v-btn v-if="extraProducts.length" variant="text" size="small" prepend-icon="mdi-plus" class="mt-2" @click="extras.push({ product_id: extraProducts[0].id, qty: 1 })">{{ t('delivery.addExtra') }}</v-btn>

        <!-- Price and total come from the server quote, never typed here -->
        <div class="quote">
          <div v-if="quoting" class="text-muted">{{ t('common.loading') }}</div>
          <v-alert v-else-if="quoteError" type="warning" density="compact">{{ quoteError }}</v-alert>
          <template v-else-if="quote">
            <div v-for="(l, i) in quote.lines" :key="i" class="q-line">
              <span>{{ l.product_name }} <span class="text-muted">× {{ qty(l.qty_total) }}<template v-if="l.qty_free"> ({{ t('sales.free') }} {{ qty(l.qty_free) }})</template></span></span>
              <span class="num">{{ kip(l.line_total) }}</span>
            </div>
            <div v-if="canDiscount" class="q-line">
              <span>{{ t('sales.discount') }}</span>
              <KipField v-model.number="discount" density="compact" hide-details="auto" class="discount" :error-messages="check.msg('discount')" />
            </div>
            <div v-if="quote.totals.deposit_amount" class="q-line">
              <span>{{ t('tanks.depositLine', { n: quote.tanks.net, rate: kip(quote.tanks.deposit_rate) }) }}</span>
              <span class="num">{{ kip(quote.totals.deposit_amount) }}</span>
            </div>
            <div class="q-line grand">
              <span>{{ t('sales.grandTotal') }}</span>
              <span class="num">{{ kip(quote.totals.grand_total) }} {{ t('common.kip') }}</span>
            </div>
          </template>
        </div>

        <TankSwap v-if="quote" v-model="tanksReturned" :tanks="quote.tanks" @update:invalid="tanksBad = $event" />

        <!-- without the right to take money the bill is a debt: said before the tap, the office collects it -->
        <v-alert v-if="!canPay && quote && quote.totals.grand_total > 0" type="info" variant="tonal" density="compact" class="mt-2">{{ t('delivery.asDebt', { amount: kip(quote.totals.grand_total) }) }}</v-alert>
        <template v-if="canPay && quote && quote.totals.grand_total > 0">
          <span class="field-label">{{ t('payments.method') }}</span>
          <v-btn-toggle v-model="payMode" mandatory divided variant="outlined" color="primary" class="pay-toggle">
            <v-btn value="CASH">{{ t('method.CASH') }}</v-btn>
            <v-btn value="TRANSFER">{{ t('method.TRANSFER') }}</v-btn>
            <v-btn value="LATER">{{ t('status.UNPAID') }}</v-btn>
          </v-btn-toggle>
          <template v-if="payMode !== 'LATER'">
            <DateField v-if="backDated" v-model="paidOn" :label="req(t('risk.paidOn'))" :min="run.run_date" :max="today" :error-messages="check.msg('paid_on')" class="mb-2" />
            <v-select v-if="accountItems.length !== 1" v-model="accountId" :items="accountItems" item-title="name" item-value="id" :label="req(t('payments.account'))" :no-data-text="t('payments.noAccount')" :error-messages="check.msg('account')" />
            <PayAmount v-model="amount" v-model:part="part" :total="quote.totals.grand_total" :label="req(t('common.amount'))" :error-messages="check.msg('amount')" />
          </template>
        </template>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" :disabled="saving" @click="close">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" size="large" :loading="saving" prepend-icon="mdi-check" @click="check.submit(trySave)">{{ t('delivery.deliver') }}</v-btn>
      </v-card-actions>
      <ConfirmMoney v-model="confirming" :title="t('pay.confirmTitle')" :rows="confirmRows" @confirm="save" />
    </v-card>
  </v-dialog>
</template>

<script setup>
import KipField from '@/components/KipField.vue';
import { useFormCheck, need, wholeNumber, partPay } from '@/composables/useFormCheck';
import { computed, reactive, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { accountForMethod, accountsFor, fitsMethod } from '@/utils/accounts';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { kip, nowLocalInput, qty, req, todayISO } from '@/utils/format';
import TankSwap from '@/components/sales/TankSwap.vue';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import PayAmount from '@/components/PayAmount.vue';
import ConfirmMoney from '@/components/ConfirmMoney.vue';

// stop: the stop being delivered (null = closed); run: its run, for date and shift
const props = defineProps({ run: { type: Object, default: null }, stop: { type: Object, default: null } });
const emit = defineEmits(['close', 'saved']);
const { t } = useI18n();
const { xs } = useDisplay();
const auth = useAuthStore();
const toMessage = useApiError();
const canDiscount = auth.can('sales.discount');
const canPay = auth.can('payments.create');

const products = useLookup('products');
const accounts = useLookup('money-accounts', '&active=true');
const waterProducts = computed(() => products.items.value.filter((p) => p.is_sellable && p.is_active && p.kind === 'WATER'));
const extraProducts = computed(() => products.items.value.filter((p) => p.is_sellable && p.is_active && !['WATER', 'FILL'].includes(p.kind)));

const water = reactive({ product_id: null, qty: 1, gift_qty: 0 });
const extras = ref([]);
const discount = ref(0);
const tanksReturned = ref(null);
const tanksBad = ref(false); // more empties typed than the customer holds
// Tanks still owed after this stop; they wait for the next run. Follows the order until typed over.
const owed = ref(0);
const owedTouched = ref(false);
const owedOpen = ref(false);
const showOwed = computed(() => owedOpen.value || owed.value !== 0 || !!check.msg('owed').length);
const payMode = ref('CASH');
const accountId = ref(null);
const amount = ref(null);
// Pay in full (amount locked to the bill) unless "pay part" is picked
const part = ref(false);
const confirming = ref(false);
const quote = ref(null);
const quoting = ref(false);
const quoteError = ref('');
const saving = ref(false);
const error = ref('');

// Only the accounts this way of paying can go into
const accountItems = computed(() => accountsFor(accounts.items.value, payMode.value));
// A run recorded later: the money usually came in on the run's own day
const today = todayISO();
const paidOn = ref(today);
const backDated = computed(() => !!props.run && props.run.run_date < today);
// Same rule as every payment: the driver's own cash account for cash, the shop's bank account for a transfer
// (several banks: the driver picks). A pick that still fits the way of paying is kept.
const myEmployee = auth.user?.employee?.id ?? null;
function pickAccount() {
  const list = accountItems.value;
  if (accountId.value && fitsMethod(list, accountId.value, payMode.value)) return;
  accountId.value = accountForMethod(list, payMode.value, myEmployee);
}

watch(() => props.stop, (stop) => {
  if (!stop) return;
  Object.assign(water, { product_id: waterProducts.value[0]?.id ?? null, qty: stop.qty_planned || stop.last_qty || 1, gift_qty: 0 });
  extras.value = [];
  discount.value = 0;
  tanksReturned.value = null;
  owed.value = 0;
  owedTouched.value = false;
  owedOpen.value = false;
  accountId.value = null;
  payMode.value = canPay ? 'CASH' : 'LATER';
  part.value = false;
  paidOn.value = props.run?.run_date || today;
  confirming.value = false;
  quote.value = null;
  error.value = '';
  quoteError.value = '';
  check.reset();
  pickAccount();
});
watch(waterProducts, (list) => {
  if (!water.product_id && list.length) water.product_id = list[0].id;
});
watch([accountItems, payMode], pickAccount);
watch(() => water.qty, (n) => {
  const planned = props.stop?.qty_planned;
  if (!owedTouched.value && planned && Number.isInteger(n)) owed.value = Math.max(0, planned - n);
});

const items = computed(() => {
  const out = [];
  if (water.product_id && Number.isInteger(water.qty) && water.qty > 0) {
    out.push({ product_id: water.product_id, qty: water.qty, gift_qty: Number.isInteger(water.gift_qty) ? water.gift_qty : 0 });
  }
  for (const e of extras.value) {
    if (e.product_id && Number.isInteger(e.qty) && e.qty > 0 && !out.some((o) => o.product_id === e.product_id)) out.push({ product_id: e.product_id, qty: e.qty, gift_qty: 0 });
  }
  return out;
});

let timer = null;
let seq = 0;
watch([items, discount, tanksReturned, () => props.stop], () => {
  clearTimeout(timer);
  if (!props.stop || !items.value.length) {
    quote.value = null;
    return;
  }
  timer = setTimeout(async () => {
    const mine = ++seq;
    quoting.value = true;
    quoteError.value = '';
    try {
      const q = await api('/sales/quote', {
        method: 'POST',
        body: { sale_date: props.run.run_date, shift: props.run.shift, channel: 'WEEKEND', customer_id: props.stop.customer_id, discount: Number.isInteger(discount.value) ? discount.value : 0, tanks_returned: tanksReturned.value ?? undefined, items: items.value },
      });
      if (mine !== seq) return;
      quote.value = q;
    } catch (err) {
      if (mine === seq) {
        quote.value = null;
        quoteError.value = toMessage(err);
      }
    } finally {
      if (mine === seq) quoting.value = false;
    }
  }, 300);
}, { deep: true });

// Only what is on the truck can be handed over; the API refuses more (TRUCK_SHORT)
const truckLeft = computed(() => (props.run?.summary?.tanks_left ?? null));
const truckMsg = computed(() => (truckLeft.value != null && Number.isInteger(water.qty) && water.qty > truckLeft.value
  ? t('errors.TRUCK_SHORT', { left: qty(Math.max(0, truckLeft.value)) }) : ''));

// Truck short: hand over what is left and keep the rest owed for the next run
function giveWhatLeft() {
  const rest = water.qty - truckLeft.value;
  owedTouched.value = true;
  owed.value = (Number.isInteger(owed.value) ? owed.value : 0) + rest;
  water.qty = truckLeft.value;
}
const owedOk = computed(() => owed.value === '' || owed.value == null || (Number.isInteger(owed.value) && owed.value >= 0));

const paying = computed(() => canPay && payMode.value !== 'LATER' && quote.value && quote.value.totals.grand_total > 0);
const check = useFormCheck(() => {
  const out = {
    water: water.product_id ? wholeNumber(water.qty) && { key: 'waterQty', params: {} } : false,
    truck: truckMsg.value && { text: truckMsg.value },
    tanks_returned: tanksBad.value && { text: t('tanks.overHeld', { n: quote.value?.tanks?.held_before ?? 0 }) },
    owed: wholeNumber(owed.value, { min: 0, required: false }),
  };
  if (canDiscount) out.gift = wholeNumber(water.gift_qty, { min: 0, required: false });
  extras.value.forEach((it, i) => { out[`ep${i}`] = need(it.product_id); out[`eq${i}`] = wholeNumber(it.qty); });
  if (quote.value) out.discount = wholeNumber(discount.value, { min: 0, required: false });
  if (paying.value) {
    out.account = need(accountId.value) && (accountItems.value.length ? 'required' : 'payments.noAccount');
    out.paid_on = backDated.value && need(paidOn.value);
    out.amount = part.value ? partPay(amount.value, quote.value.totals.grand_total) : false;
  }
  if (!Object.values(out).some(Boolean)) {
    if (quoteError.value) out.quote = { text: quoteError.value };
    else if (quoting.value || !quote.value) out.quote = { text: t('sales.quoting') };
  }
  return out;
});

// A part payment leaves a debt: show total / taken / still owed once more before saving
const confirmRows = computed(() => {
  const total = quote.value?.totals.grand_total ?? 0;
  return [
    { label: t('sales.grandTotal'), amount: total },
    { label: t('pay.taken'), amount: amount.value || 0 },
    { label: t('pay.stillOwed'), amount: total - (amount.value || 0), strong: true },
  ];
});
function trySave() {
  if (paying.value && part.value) confirming.value = true;
  else save();
}

async function save() {
  if (saving.value) return;
  saving.value = true;
  error.value = '';
  const body = { items: items.value, discount: Number.isInteger(discount.value) ? discount.value : 0, tanks_returned: tanksReturned.value ?? undefined, qty_owed: owed.value > 0 ? owed.value : undefined };
  if (paying.value) body.payment = { method: payMode.value, money_account_id: accountId.value, amount: amount.value, ...(backDated.value && { paid_at: paidOn.value === today ? nowLocalInput() : `${paidOn.value}T12:00` }) };
  try {
    const run = await api(`/delivery/runs/${props.run.id}/stops/${props.stop.id}/deliver`, { method: 'POST', body });
    emit('saved', run);
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}

function close() {
  if (!saving.value) emit('close');
}
</script>

<style scoped>
.who {
  font-size: var(--fs-sm);
  margin-bottom: var(--sp-3);
}
.debt {
  display: inline-block;
  margin-left: var(--sp-2);
  padding: 0 8px;
  border-radius: 99px;
  background: var(--c-warning-soft);
  color: var(--c-warning);
  font-size: var(--fs-xs);
}
.water {
  display: flex;
  gap: var(--sp-3);
  align-items: center;
  flex-wrap: wrap;
}
.water-product {
  flex: 1 1 200px;
  min-width: 0;
}
.stepper {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
}
.step-input {
  width: 72px;
  height: 48px;
  text-align: center;
  font-size: var(--fs-xl);
  font-weight: 600;
  color: var(--c-navy);
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-sm);
  font-variant-numeric: tabular-nums;
}
.step-input:focus {
  outline: 2px solid var(--c-primary);
  outline-offset: -1px;
}
.truck {
  margin-top: var(--sp-2);
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
}
.tip {
  font-size: var(--fs-xs);
  margin-top: 2px;
}
.minor {
  display: flex;
  gap: var(--sp-3);
  margin-top: var(--sp-3);
  flex-wrap: wrap;
}
.gift,
.owed {
  flex: 0 1 200px;
}
.owed-open {
  align-self: center;
}
.extra-row {
  display: flex;
  gap: var(--sp-2);
  align-items: flex-start;
  margin-top: var(--sp-3);
}
.extra-product {
  flex: 1 1 auto;
  min-width: 0;
}
.extra-qty {
  flex: 0 0 96px;
}
.quote {
  margin: var(--sp-4) 0;
  padding: var(--sp-3) var(--sp-4);
  background: var(--c-bg);
  border-radius: var(--r-md);
  min-height: 48px;
}
.q-line {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--sp-3);
  font-size: var(--fs-sm);
  padding: 2px 0;
}
.grand {
  font-size: var(--fs-lg);
  font-weight: 600;
  color: var(--c-navy);
  border-top: 1px solid var(--c-border);
  margin-top: var(--sp-2);
  padding-top: var(--sp-2);
}
.discount {
  max-width: 140px;
}
.pay-toggle {
  width: 100%;
  margin-bottom: var(--sp-3);
}
.pay-toggle .v-btn {
  flex: 1 1 0;
}
</style>
