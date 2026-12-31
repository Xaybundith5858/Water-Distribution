<template>
  <v-dialog :model-value="modelValue" max-width="860" scrollable persistent :fullscreen="xs" @update:model-value="close">
    <v-card>
      <DialogHeader :title="brief ? t('simple.sell') : t('sales.new')" :subtitle="brief ? '' : t('dlg.sale')" :icon="ICON.sale" :disabled="saving" @close="close" />
      <v-card-text class="pt-4">
        <v-alert v-if="error" ref="errorBox" type="error" density="compact" class="mb-4">{{ error }}</v-alert>

        <!-- Two kinds of sale that never mix: an agent refills their own tanks, a customer buys water in ours.
             The choice decides which customers and which products can be picked -->
        <v-btn-toggle :model-value="kind" mandatory divided variant="outlined" color="primary" class="pay-toggle kind-toggle" :aria-label="t('sales.kindLabel')" @update:model-value="pickKind">
          <v-btn value="RETAIL" prepend-icon="mdi-account-outline">{{ t('sales.kindRetail') }}</v-btn>
          <v-btn value="AGENT" prepend-icon="mdi-water-sync">{{ t('sales.kindAgent') }}</v-btn>
        </v-btn-toggle>
        <!-- agents come every day: the notebook's week goes in on one page instead of a bill at a time -->
        <v-btn v-if="kind === 'AGENT' && canWeek" variant="tonal" color="primary" prepend-icon="mdi-table-edit" class="mb-4" :disabled="saving" @click="openWeek">{{ t('week.open') }}</v-btn>

        <div class="form-grid" :class="{ brief }">
          <v-autocomplete
            v-model="form.customer_id"
            :items="customerItems"
            item-title="label"
            item-value="id"
            :label="req(kind === 'AGENT' ? t('sales.whichAgent') : brief ? t('simple.who') : t('sales.customer'))"
            :loading="customers.loading.value"
            :autofocus="!customerId"
            class="span-2"
            :error-messages="check.msg('customer_id')"
          />
          <!-- simple view: the day the bill is for is always readable, and opens when it was sold another day -->
          <div v-if="brief && !dateOpen" class="date-brief">
            <span>{{ t('common.date') }} <b>{{ shortDate(form.sale_date) }}</b></span>
            <v-btn size="small" variant="outlined" @click="dateOpen = true">{{ t('simple.fix') }}</v-btn>
          </div>
          <DateField v-else v-model="form.sale_date" warn-old :label="req(t('common.date'))" :max="today" :error-messages="check.msg('sale_date')" />
          <v-select v-if="!brief" v-model="form.shift" :items="shiftItems" :label="t('sales.shift')" />
        </div>
        <div v-if="customer && (customer.balance_due > 0 || customer.tanks_held > 0)" class="cust-now">
          <span v-if="customer.balance_due > 0" class="text-warning">{{ t('sales.owingNow', { n: kip(customer.balance_due) }) }}</span>
          <span v-if="customer.tanks_held > 0" class="text-muted">{{ t('sales.tanksHeldNow', { n: qty(customer.tanks_held) }) }}</span>
        </div>

        <!-- the person's own house: not agents (they come to the plant), not the shared walk-in customer -->
        <SalePin v-if="canPin && customer && customer.category !== 'AGENT' && customer.code !== 'C0000'" :customer="customer" />

        <BonusRateAlert v-if="customer && customer.category === 'AGENT' && !(customer.bonus_bp > 0)" :agent="customer" class="mb-3" @saved="bump += 1" />

        <!-- Agents: their tanks at the plant as soon as the agent is picked; the washed ones fill the quantity -->
        <div v-if="agentNow && (!hideTanks || agentNow.stored > 0)" class="agent-now">
          <v-icon icon="mdi-warehouse" size="18" />
          <div>
            <b>{{ t('intake.agentNow', { name: agentNow.name, stored: qty(agentNow.stored), ready: qty(agentNow.ready), wait: qty(agentNow.wait) }) }}</b>
            <span v-if="agentNow.filled" class="d-block text-muted">{{ t('intake.agentFilled', { n: qty(agentNow.filled) }) }}</span>
            <span v-else-if="!hideTanks && agentNow.stored <= 0" class="d-block text-warning">{{ t('intake.agentNoneStored') }}</span>
            <span v-else-if="!hideTanks && agentNow.ready <= 0" class="d-block text-warning">{{ t('intake.agentNoneReady') }}</span>
          </div>
        </div>
        <div v-if="!brief && customer && customer.category !== 'AGENT'" class="mb-2">
          <span class="field-label">{{ t('sales.channel') }}</span>
          <v-btn-toggle v-model="form.channel" mandatory density="comfortable" variant="outlined" divided color="primary">
            <v-btn value="WEEKEND" @click="channelFrom = ''">{{ t('channel.WEEKEND') }}</v-btn>
            <v-btn value="VILLAGE" @click="channelFrom = ''">{{ t('channel.VILLAGE') }}</v-btn>
          </v-btn-toggle>
          <!-- the system picked the channel: say from what, so a wrong one is noticed before saving -->
          <div v-if="channelFrom" class="channel-from"><v-icon icon="mdi-information-outline" size="16" />{{ channelFrom === 'day' ? t('sales.channelDay') : t('sales.channelLast', { date: shortDate(channelFrom) }) }}</div>
        </div>

        <!-- Simple view: one product (the usual one for this customer), so only the number of tanks is asked -->
        <template v-if="brief">
          <label class="field-label" for="brief-qty">{{ t('simple.howMany') }} · {{ briefProduct?.name }}</label>
          <div class="stepper">
            <v-btn icon="mdi-minus" variant="outlined" :aria-label="t('simple.less')" @click="step(-1)" />
            <v-text-field id="brief-qty" :ref="(el) => setQtyRef(el, 0)" v-model.number="form.items[0].qty" type="number" min="1" inputmode="numeric" hide-details="auto" :error-messages="check.msg('q0')" />
            <v-btn icon="mdi-plus" variant="outlined" :aria-label="t('simple.plus')" @click="step(1)" />
          </div>
        </template>
        <template v-else>
        <div class="section-title">{{ t('sales.items') }}</div>
        <div v-for="(it, i) in form.items" :key="i" class="item-row">
          <v-select v-model="it.product_id" :items="productItems" item-title="name" item-value="id" :label="req(t('sales.product'))" class="item-product" hide-details="auto" :error-messages="check.msg(`p${i}`)" />
          <v-text-field :ref="(el) => setQtyRef(el, i)" v-model.number="it.qty" type="number" min="1" inputmode="numeric" :label="req(t('sales.qty'))" class="item-qty" hide-details="auto" :error-messages="check.msg(`q${i}`)" />
          <v-text-field v-if="canDiscount" v-model.number="it.gift_qty" type="number" min="0" :label="t('sales.gift')" class="item-qty" hide-details="auto" :error-messages="check.msg(`g${i}`)" />
          <v-btn icon="mdi-close" variant="text" size="small" :disabled="form.items.length === 1" :aria-label="t('common.remove')" @click="form.items.splice(i, 1)" />
        </div>
        <v-btn variant="text" prepend-icon="mdi-plus" size="small" class="mt-1" @click="addItem">{{ t('sales.addItem') }}</v-btn>
        </template>

        <!-- the bill is dated before this customer's own price starts: the common price would be used without a word -->
        <v-alert v-if="noOwnPrice" type="warning" density="compact" class="mt-3">{{ t('risk.noOwnPrice', { name: customerName, used: kip(noOwnPrice.sale_price) }) }}</v-alert>
        <v-alert v-for="p in priceNotYet" :key="p.product_id" type="warning" density="compact" class="mt-3">
          <b>{{ t('sales.priceNotYet', { name: customerName, own: kip(p.own), from: shortDate(p.from) }) }}</b>
          <span class="d-block">{{ t('sales.priceNotYetSub', { date: shortDate(form.sale_date), used: kip(p.used) }) }}</span>
        </v-alert>

        <!-- Server-computed preview: prices and free tanks come from the API, never typed here -->
        <div v-if="!brief || quote || quoteError" class="quote">
          <div v-if="quoting" class="text-muted">{{ t('common.loading') }}</div>
          <v-alert v-else-if="quoteError" type="warning" density="compact">{{ quoteError }}</v-alert>
          <template v-else-if="quote">
            <div v-if="quote.bonus && (!brief || quote.bonus.entitled_qty > 0)" class="bonus-line">
              <v-icon icon="mdi-gift-outline" size="18" />
              {{ t('sales.bonusInfo', { entitled: quote.bonus.entitled_qty, used: quote.bonus.used_before, now: quote.bonus.used_now, left: quote.bonus.left_after }) }}
            </div>
            <!-- Agents: their own tanks left at the plant before and after this pickup -->
            <div v-if="quote.stored && quote.stored.after >= 0" class="bonus-line stored-line">
              <v-icon icon="mdi-warehouse" size="18" />
              <span>
                {{ t('intake.saleLine', { before: quote.stored.before, take: quote.stored.take, after: quote.stored.after }) }}
              </span>
            </div>
            <!-- Fewer of their tanks washed than this bill takes: the wash is recorded first (the server checks the same) -->
            <div v-if="!hideTanks && quote.stored && quote.stored.after >= 0 && unwashedShort > 0" class="stored-missing">
              <v-icon icon="mdi-water-sync" size="18" />
              <span class="grow">
                <b>{{ t('intake.saleWashFirst', { name: customerName, ready: Math.max(0, quote.stored.ready), take: quote.stored.take }) }}</b>
                <span class="d-block text-muted">{{ t('intake.saleWashFirstSub', { n: unwashedShort }) }}</span>
              </span>
              <v-btn v-if="canIntake" size="small" variant="flat" color="warning" prepend-icon="mdi-water-sync" @click="goWash">{{ t('intake.washBtn') }}</v-btn>
            </div>
            <!-- More taken than the drop-offs recorded: say it plainly and let the drop-off be recorded from here -->
            <div v-else-if="!hideTanks && quote.stored && quote.stored.after < 0" class="stored-missing">
              <v-icon icon="mdi-warehouse" size="18" />
              <span class="grow">
                <b>{{ t('intake.saleMissing', { name: customerName, n: -quote.stored.after }) }}</b>
                <span class="d-block text-muted">{{ t('intake.saleMissingSub', { before: quote.stored.before, take: quote.stored.take }) }}</span>
                <!-- the wash those tanks need afterwards is said now, not only once the drop-off is recorded -->
                <span v-if="unwashedShort > 0" class="d-block">{{ t('intake.saleThenWash', { n: unwashedShort, ready: Math.max(0, quote.stored.ready), take: quote.stored.take }) }}</span>
              </span>
              <v-btn v-if="canIntake" size="small" variant="flat" color="warning" :loading="intaking" prepend-icon="mdi-plus" @click="recordIntake(-quote.stored.after)">
                {{ t('intake.recordBtn', { n: -quote.stored.after }) }}
              </v-btn>
            </div>
            <v-alert v-if="intakeError" type="error" density="compact" class="mb-2">{{ intakeError }}</v-alert>
            <v-table v-if="!brief" v-card-table density="compact" class="quote-table">
              <thead>
                <tr>
                  <th>{{ t('sales.product') }}</th>
                  <th class="num">{{ t('sales.qty') }}</th>
                  <th class="num">{{ t('sales.free') }}</th>
                  <th class="num">{{ t('sales.unitPrice') }}</th>
                  <th class="num">{{ t('common.amount') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(l, i) in quote.lines" :key="i">
                  <td>
                    {{ l.product_name }}
                    <v-chip v-if="l.free_reason" size="x-small" label variant="tonal" :color="l.free_reason === 'BONUS' ? 'primary' : 'success'" class="ml-1">{{ t(`sales.reason.${l.free_reason}`) }}</v-chip>
                  </td>
                  <td class="num">{{ qty(l.qty_total) }}</td>
                  <td class="num">{{ l.qty_free ? qty(l.qty_free) : '' }}</td>
                  <td class="num">{{ kip(l.unit_price) }}</td>
                  <td class="num card-amt">{{ kip(l.line_total) }}</td>
                </tr>
              </tbody>
            </v-table>
            <div class="totals">
              <div v-if="canDiscount && !brief" class="total-row">
                <span>{{ t('sales.discount') }}</span>
                <KipField v-model.number="form.discount" density="compact" hide-details="auto" class="discount" :error-messages="check.msg('discount')" />
              </div>
              <div v-if="quote.totals.deposit_amount" class="total-row">
                <span>{{ t('tanks.depositLine', { n: quote.tanks.net, rate: kip(quote.tanks.deposit_rate) }) }}</span>
                <span class="num">{{ kip(quote.totals.deposit_amount) }}</span>
              </div>
              <div class="total-row grand">
                <span>{{ t('sales.grandTotal') }}</span>
                <span class="num">{{ kip(quote.totals.grand_total) }} {{ t('common.kip') }}</span>
              </div>
            </div>
          </template>
          <div v-else class="quote-hint"><v-icon icon="mdi-information-outline" size="18" />{{ customer && form.items[0]?.product_id ? t('sales.quoteHintQty') : t('sales.quoteHint') }}</div>
        </div>

        <!-- Empties back decide what the customer holds, so the simple view still says the number it will save -->
        <div v-if="brief && quote?.tanks" class="swap-brief">
          <v-icon icon="mdi-swap-horizontal" size="20" />
          <span>{{ t('tanks.swapLine', { out: quote.tanks.out, back: quote.tanks.returned }) }}</span>
          <HeldChange :tanks="quote.tanks" />
          <v-btn v-if="quote.tanks.returned > 0" size="small" variant="outlined" @click="form.tanks_returned = 0">{{ t('tanks.noEmpties') }}</v-btn>
          <v-btn size="small" variant="outlined" @click="more = true">{{ t('simple.fix') }}</v-btn>
        </div>
        <TankSwap v-else-if="quote" v-model="form.tanks_returned" :tanks="quote.tanks" @update:invalid="tanksBad = $event" />

        <!-- Same three choices as the delivery stop: cash / transfer / pay later. A non-agent sale starts on cash
             (most village sales are paid at once); agents pay in instalments, so they start on later -->
        <template v-if="quote && quote.totals.grand_total > 0">
          <span class="field-label">{{ brief ? t('simple.howPaid') : t('payments.method') }}</span>
          <v-btn-toggle v-model="payMode" mandatory divided variant="outlined" color="primary" class="pay-toggle" :class="{ tall: brief }">
            <v-btn value="CASH">{{ t('method.CASH') }}</v-btn>
            <v-btn value="TRANSFER">{{ t('method.TRANSFER') }}</v-btn>
            <v-btn v-if="!walkIn" value="LATER">{{ t('status.UNPAID') }}</v-btn>
          </v-btn-toggle>
          <p v-if="walkIn" class="text-muted walkin-note">{{ t('risk.walkInPays') }}</p>
        </template>
        <template v-if="payNow">
          <DateField v-if="backDated" v-model="pay.paid_on" :label="req(t('risk.paidOn'))" :min="form.sale_date" :max="today" :error-messages="check.msg('paid_on')" class="mb-2" />
          <v-select v-if="showAccount" v-model="pay.money_account_id" :items="accountItems" item-title="name" item-value="id" :label="req(t('payments.account'))" :no-data-text="t('payments.noAccount')" :error-messages="check.msg('pay_account')" />
          <PayAmount v-show="!brief" :full-only="walkIn" v-model="pay.amount" v-model:part="pay.part" :total="quote?.totals.grand_total ?? null" :label="req(t('common.amount'))" :error-messages="check.msg('pay_amount')" class="pay-box" />
        </template>
        <v-btn v-if="brief" variant="text" size="small" append-icon="mdi-chevron-down" class="mt-2" @click="more = true">{{ t('common.moreFields') }}</v-btn>
      </v-card-text>
      <v-card-actions>
        <span v-if="!brief" class="req-note">{{ t('check.requiredNote') }}</span>
        <v-spacer />
        <v-btn variant="text" :disabled="saving" @click="close">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(trySave)">{{ t('common.save') }}</v-btn>
      </v-card-actions>
      <ConfirmMoney v-model="confirming" :title="payNow ? t('pay.confirmTitle') : t('sales.confirmUnpaidTitle')" :rows="confirmRows" @confirm="save" />
      <RepeatDialog ref="repeat" />
      <RiskDialog ref="risk" />
    </v-card>
  </v-dialog>
  <AgentWeekDialog v-model="weekOpen" @saved="emit('week')" />
</template>

<script setup>
import KipField from '@/components/KipField.vue';
import { accountForMethod, accountsFor, fitsMethod } from '@/utils/accounts';
import { useFormCheck, need, wholeNumber, partPay } from '@/composables/useFormCheck';
import { computed, nextTick, reactive, ref, watch, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useDisplay } from 'vuetify';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useSimpleStore } from '@/stores/simple';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { kip, qty, shortDate, todayISO, nowLocalInput, req, customerLabel } from '@/utils/format';
import AgentWeekDialog from './AgentWeekDialog.vue';
import TankSwap from './TankSwap.vue';
import HeldChange from './HeldChange.vue';
import SalePin from './SalePin.vue';
import BonusRateAlert from './BonusRateAlert.vue';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import PayAmount from '@/components/PayAmount.vue';
import ConfirmMoney from '@/components/ConfirmMoney.vue';
import RepeatDialog from '@/components/RepeatDialog.vue';
import RiskDialog from '@/components/RiskDialog.vue';
import { useRisks } from '@/composables/useRisks';

const props = defineProps({ modelValue: Boolean, customerId: { type: Number, default: null }, resume: Boolean });
const emit = defineEmits(['update:modelValue', 'saved', 'week']);
const { t } = useI18n();
// the longest form: full screen on a phone, like the wash and delivery forms
const { xs } = useDisplay();
// Discounts and gift tanks lower the set price; only roles with sales.discount see them (the API enforces it too)
const canDiscount = useAuthStore().can('sales.discount');
const canWeek = useAuthStore().can('sales.view'); // the week page shows the bills already there
const canPin = useAuthStore().can('customers.manage');
const canIntake = useAuthStore().can('production.manage');
// agent tanks this bill takes beyond the ones recorded washed
const unwashedShort = computed(() => {
  const s = quote.value?.stored;
  return s && s.ready != null && s.take > s.ready ? s.take - Math.max(0, s.ready) : 0;
});
const toMessage = useApiError();
const notify = useNotifyStore();

const customers = useLookup('customers');
const products = useLookup('products');
const accounts = useLookup('money-accounts');
const today = todayISO();

// Which kind of sale this is. A customer sold a refill by mistake would pay the refill price and our tanks would
// not be counted, so each kind offers only its own customers and never the other kind's water.
const kind = ref('RETAIL');
const weekOpen = ref(false);
function openWeek() {
  emit('update:modelValue', false);
  weekOpen.value = true;
}
const NOT_FOR = { AGENT: 'WATER', RETAIL: 'FILL' };
const customerItems = computed(() =>
  customers.items.value
    .filter((c) => c.category === kind.value)
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((c) => ({ ...c, label: customerLabel(c) })),
);
// Water first, then refills, then caps and the rest, so the list opens on what is sold most
const KIND_ORDER = { WATER: 0, FILL: 1 };
const productItems = computed(() => products.items.value.filter((p) => p.is_sellable && p.kind !== NOT_FOR[kind.value]).sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9)));
const shiftItems = computed(() => ['MORNING', 'EVENING', 'EXTRA'].map((v) => ({ value: v, title: t(`shift.${v}`) })));

const blank = () => ({
  customer_id: null,
  sale_date: today,
  shift: Number(nowLocalInput().slice(11, 13)) < 12 ? 'MORNING' : 'EVENING',
  channel: 'VILLAGE',
  discount: 0,
  tanks_returned: null,
  items: [{ product_id: null, qty: null, gift_qty: 0 }],
});
const form = reactive(blank());
const payMode = ref('LATER'); // CASH / TRANSFER / LATER (the toggle)
const pay = reactive({ method: 'CASH', money_account_id: null, amount: null, part: false, paid_on: today });
const confirming = ref(false);
const repeat = ref(null);
const risk = ref(null);
const { oldDate, manyTanks } = useRisks();
const quote = ref(null);
const payNow = computed(() => payMode.value !== 'LATER' && !!quote.value && quote.value.totals.grand_total > 0);
const quoteError = ref('');
const tanksBad = ref(false); // more empties typed than the customer holds
const quoting = ref(false);
const saving = ref(false);
const error = ref('');
// a rejected save on a long phone form: bring the message into view
const errorBox = ref(null);
watch(error, (msg) => { if (msg) nextTick(() => errorBox.value?.$el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })); });

const customer = computed(() => customers.items.value.find((c) => c.id === form.customer_id));
// Only the accounts this way of paying can go into
const accountItems = computed(() => accountsFor(accounts.items.value, pay.method));
const walkIn = computed(() => customer.value?.code === 'C0000'); // shared by many buyers: nobody to collect a debt from
const backDated = computed(() => !!form.sale_date && form.sale_date < today);
// a bill recorded later: the money usually came in on the bill's own day
watch(() => form.sale_date, (d) => { pay.paid_on = d; });
const myEmployee = useAuthStore().user?.employee?.id ?? null; // their own cash account is the default for cash

function defaultProduct() {
  const usual = kind.value === 'AGENT' ? 'FILL' : 'WATER';
  return productItems.value.find((p) => p.kind === usual)?.id ?? null;
}
// Changing the kind starts the customer and the items over; the date and shift stay
function pickKind(k) {
  if (!k || k === kind.value) return;
  kind.value = k;
  form.customer_id = null;
  form.discount = 0;
  form.items = [{ product_id: defaultProduct(), qty: null, gift_qty: 0 }];
  quote.value = null;
  quoteError.value = '';
  error.value = '';
  check.reset();
}

// Agents always buy through the AGENT channel. Others start on the channel of their last bill (owner, 2026-12-12:
// a village customer buying on a Saturday is still a village sale); with no bill yet, weekend on Sat/Sun.
// Opening-debt bills (no items) and void bills say nothing about how the customer buys, so they are skipped.
let channelAsk = 0;
// what the starting channel came from: '' (picked by hand, or an agent), 'day', or the last bill's date
const channelFrom = ref('');
async function lastChannel(c) {
  const ask = ++channelAsk;
  const dayDefault = form.channel;
  try {
    const res = await api(`/sales?customer_id=${c.id}&status=COMPLETED&limit=10`);
    const last = (res.data || []).find((s) => ['WEEKEND', 'VILLAGE'].includes(s.channel) && !Number(s.opening_amount));
    // only if nothing changed meanwhile: same customer, and the user has not picked a channel themself
    if (last && ask === channelAsk && customer.value?.id === c.id && form.channel === dayDefault && channelFrom.value === 'day') {
      form.channel = last.channel;
      channelFrom.value = last.sale_date;
    }
  } catch {
    // the weekday default stays: this only picks a starting value
  }
}
// the date moved after the channel was set from it: the note would no longer be true
watch(() => form.sale_date, () => { if (channelFrom.value === 'day') channelFrom.value = ''; });
watch(customer, (c, before) => {
  // the list was loaded again (a pin or a drop-off saved from this form): same customer, keep what was chosen
  if (c && c.id === before?.id) {
    if (c.category === 'AGENT') loadAgentNow(c.id);
    return;
  }
  form.tanks_returned = null;
  payMode.value = c && c.category !== 'AGENT' ? 'CASH' : 'LATER';
  channelAsk += 1;
  channelFrom.value = '';
  if (!c) return;
  // set from a link or a draft, not from the list: the kind follows the customer, and no item of the other kind stays
  if (c.category !== kind.value) {
    kind.value = c.category;
    form.items.forEach((it) => { if (!productItems.value.some((p) => p.id === it.product_id)) it.product_id = defaultProduct(); });
  }
  if (c.category === 'AGENT') form.channel = 'AGENT';
  else {
    const day = new Date(`${form.sale_date}T12:00:00Z`).getUTCDay();
    form.channel = day === 0 || day === 6 ? 'WEEKEND' : 'VILLAGE';
    channelFrom.value = 'day';
    if (useAuthStore().can('sales.view')) lastChannel(c);
  }
  if (form.items.length === 1 && !form.items[0].qty) form.items[0].product_id = defaultProduct();
  if (c.category === 'AGENT') loadAgentNow(c.id);
  // the customer is picked: the quantity is the next thing to type (after the picker's menu has closed)
  if (!form.items[0]?.qty) setTimeout(() => firstQty?.focus(), 200);
});
// An agent's tanks at the plant, read fresh (washing changes them): stored, washed waiting, still to wash.
// With nothing typed yet, the quantity starts at the washed ones: what the agent comes to pick up.
const agentNow = ref(null);
let agentAsk = 0;
async function loadAgentNow(id) {
  const ask = ++agentAsk;
  try {
    const c = await api(`/master/customers/${id}`);
    if (ask !== agentAsk || form.customer_id !== id) return;
    const stored = Number(c.tanks_stored) || 0;
    const ready = Number(c.tanks_ready) || 0;
    let filled = 0;
    const first = form.items[0];
    if (form.items.length === 1 && !first.qty && ready > 0 && products.items.value.find((p) => p.id === first.product_id)?.kind === 'FILL') {
      first.qty = ready;
      filled = ready;
    }
    agentNow.value = { name: c.name, stored, ready, wait: Math.max(0, stored - ready), filled };
  } catch {
    agentNow.value = null; // a hint only: the quote still shows the agent's tanks once a quantity is in
  }
}
watch(() => form.customer_id, () => { agentNow.value = null; });

// The customer's own prices with their start dates. A bill dated before the first one is priced at the product's
// common price (server rule): said here when the two differ, so a back-dated bill is not wrong unnoticed.
const ownPrices = ref([]);
const pricesOf = ref(null); // the customer whose prices are in
const canPrices = useAuthStore().can('customers.view');
let priceAsk = 0;
watch([() => form.customer_id, () => props.modelValue], async ([id, open]) => {
  const ask = ++priceAsk;
  ownPrices.value = [];
  pricesOf.value = null;
  if (!id || !open || !canPrices) return;
  try {
    const res = await api(`/customers/${id}/prices`);
    if (ask === priceAsk) {
      ownPrices.value = res.data;
      pricesOf.value = id;
    }
  } catch {
    // a hint only: the unit price in the preview is still the server's
  }
}, { immediate: true });
const priceNotYet = computed(() => {
  if (!form.sale_date) return [];
  return [...new Set(form.items.map((i) => i.product_id))].flatMap((id) => {
    const starts = ownPrices.value.filter((p) => p.product_id === id).sort((a, b) => a.effective_from.localeCompare(b.effective_from));
    const used = products.items.value.find((p) => p.id === id)?.sale_price;
    if (!starts.length || starts[0].effective_from <= form.sale_date || Number(starts[0].price) === Number(used)) return [];
    return [{ product_id: id, own: starts[0].price, from: starts[0].effective_from, used }];
  });
});
// An agent agrees a price of their own; with none set the bill quietly takes the common refill price
const noOwnPrice = computed(() => {
  if (customer.value?.category !== 'AGENT' || pricesOf.value !== form.customer_id) return null;
  const p = products.items.value.find((x) => x.kind === 'FILL' && x.sale_price && form.items.some((i) => i.product_id === x.id));
  return p && !ownPrices.value.some((o) => o.product_id === p.id) ? p : null;
});
let firstQty = null;
function setQtyRef(el, i) { if (i === 0) firstQty = el; }

// A bill left to record its agent's wash first is kept on this tab (sessionStorage, never sent anywhere)
// and opened again when the wash form sends the user back (?resume=1)
const DRAFT_KEY = 'sale.draft';
const router = useRouter();
function goWash() {
  sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ form: JSON.parse(JSON.stringify(form)), payMode: payMode.value, pay: { method: pay.method, money_account_id: pay.money_account_id } }));
  router.push({ name: 'production', query: { new: '1', agent: String(form.customer_id), qty: String(unwashedShort.value), back: 'sale' } });
}
function takeDraft() {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
    sessionStorage.removeItem(DRAFT_KEY);
    return d?.form ? d : null;
  } catch {
    return null;
  }
}

function onOpen(open) {
  if (!open) return;
  const draft = props.resume ? takeDraft() : null;
  Object.assign(form, blank(), { customer_id: props.customerId });
  dateOpen.value = false;
  tanksRefused.value = false;
  more.value = !!draft; // a draft may carry values from the full form
  payMode.value = customer.value && customer.value.category !== 'AGENT' ? 'CASH' : 'LATER';
  Object.assign(pay, { method: 'CASH', money_account_id: null, amount: null, part: false, paid_on: form.sale_date });
  confirming.value = false;
  quote.value = null;
  error.value = '';
  quoteError.value = '';
  check.reset();
  kind.value = customer.value?.category || 'RETAIL';
  form.items[0].product_id = defaultProduct();
  if (draft) {
    Object.assign(form, draft.form);
    // the customer watcher resets channel, empties and payment when the customer is set: put the draft's back after it
    nextTick(() => {
      channelFrom.value = '';
      channelAsk += 1; // the draft's channel wins over a last-bill lookup still on its way
      Object.assign(form, { channel: draft.form.channel, tanks_returned: draft.form.tanks_returned });
      payMode.value = draft.payMode;
      Object.assign(pay, draft.pay);
    });
  }
}
watch(() => props.modelValue, onOpen);
// opened from a link before the products arrived: the first line gets its product once they do
watch(() => productItems.value.length, (n) => {
  if (n && props.modelValue && form.items.length === 1 && !form.items[0].product_id) form.items[0].product_id = defaultProduct();
});
// a page may open the form (?new=1, ?customer=) before this dialog is mounted: fill it once everything is set up
onMounted(() => onOpen(props.modelValue));

// Paying in full is the default each time; PayAmount keeps the amount equal to the bill total
// (quantity, discount, tanks) so an old total is never saved by mistake as a part payment
watch(() => pay.method, (m) => { if (pay.money_account_id && !fitsMethod(accounts.items.value, pay.money_account_id, m)) pay.money_account_id = accountForMethod(accounts.items.value, m, myEmployee); });
watch(payMode, (m) => { if (m !== 'LATER') pay.method = m; });
// the accounts arrived (or changed) after the payment was opened
watch(accountItems, (list) => { if (payNow.value && !list.some((a) => a.id === pay.money_account_id)) pay.money_account_id = accountForMethod(accounts.items.value, pay.method, myEmployee); });
watch(payNow, (on) => {
  if (on) {
    pay.part = false;
    if (!pay.money_account_id) pay.money_account_id = accountForMethod(accounts.items.value, pay.method, myEmployee);
  }
});

// Simple view: who, how many, how paid. The rest keeps the system's usual values and shows under "more details";
// once opened it stays open for this bill, so nothing typed there is ever out of sight.
const simple = useSimpleStore();
const more = ref(false);
// Agents' own tanks at the plant are not recorded by someone on the simple view, so what is missing there is not
// brought up, until the server refuses a bill for it (tank counting is on): then the way to put it right shows.
const tanksRefused = ref(false);
const hideTanks = computed(() => simple.on && !tanksRefused.value);
const dateOpen = ref(false);
const briefProduct = computed(() => products.items.value.find((p) => p.id === form.items[0]?.product_id));
const brief = computed(() => simple.on && !more.value && form.items.length === 1 && !!briefProduct.value);
// the account is asked only when the system cannot pick it by itself (e.g. two banks)
const showAccount = computed(() => accountItems.value.length !== 1 && (!brief.value || !accountForMethod(accounts.items.value, pay.method, myEmployee)));
function step(n) {
  form.items[0].qty = Math.max(1, (Number(form.items[0].qty) || 0) + n);
}

function addItem() {
  form.items.push({ product_id: null, qty: null, gift_qty: 0 });
}

const validItems = computed(() => form.items.filter((i) => i.product_id && Number.isInteger(i.qty) && i.qty > 0));
const body = computed(() => ({
  sale_date: form.sale_date,
  shift: form.shift,
  channel: form.channel,
  customer_id: form.customer_id,
  discount: Number.isInteger(form.discount) ? form.discount : 0,
  tanks_returned: form.tanks_returned ?? undefined,
  items: validItems.value.map((i) => ({ product_id: i.product_id, qty: i.qty, gift_qty: Number.isInteger(i.gift_qty) ? i.gift_qty : 0 })),
}));

// Agent drop-off recorded from the bill (the tanks they brought for it); then the quote is worked out again
const customerName = computed(() => customers.items.value.find((c) => c.id === form.customer_id)?.name || '');
const intaking = ref(false);
const intakeError = ref('');
const bump = ref(0);
async function recordIntake(n) {
  intaking.value = true;
  intakeError.value = '';
  try {
    const intake = await api('/tank-intakes', { method: 'POST', body: { intake_date: form.sale_date, customer_id: form.customer_id, qty: n } });
    notify.success(t('intake.saved', { no: intake.intake_no, name: intake.customer?.name, n }));
    bump.value += 1;
  } catch (err) {
    intakeError.value = toMessage(err);
  } finally {
    intaking.value = false;
  }
}

let timer = null;
let seq = 0;
watch([body, bump], ([b]) => {
  clearTimeout(timer);
  if (!b.customer_id || !b.items.length || !b.sale_date) {
    quote.value = null;
    return;
  }
  timer = setTimeout(async () => {
    const mine = ++seq;
    quoting.value = true;
    quoteError.value = '';
    try {
      const q = await api('/sales/quote', { method: 'POST', body: b });
      if (mine === seq) quote.value = q;
    } catch (err) {
      if (mine === seq) {
        quote.value = null;
        quoteError.value = toMessage(err);
      }
    } finally {
      if (mine === seq) quoting.value = false;
    }
  }, 350);
}, { deep: true });

const check = useFormCheck(() => {
  const out = {
    customer_id: need(form.customer_id),
    sale_date: need(form.sale_date),
    tanks_returned: tanksBad.value && { text: t('tanks.overHeld', { n: quote.value?.tanks?.held_before ?? 0 }) },
  };
  form.items.forEach((it, i) => {
    out[`p${i}`] = need(it.product_id);
    out[`q${i}`] = wholeNumber(it.qty);
    if (canDiscount) out[`g${i}`] = wholeNumber(it.gift_qty, { min: 0, required: false });
  });
  if (canDiscount && quote.value) out.discount = wholeNumber(form.discount, { min: 0, required: false });
  if (payNow.value) {
    out.pay_account = need(pay.money_account_id) && (accountItems.value.length ? 'required' : 'payments.noAccount');
    out.paid_on = backDated.value && need(pay.paid_on);
    out.pay_amount = pay.part ? partPay(pay.amount, quote.value?.totals.grand_total ?? 0) : !!quote.value && quote.value.totals.grand_total <= 0 && 'check.totalZero';
  }
  if (walkIn.value && quote.value?.totals.grand_total > 0 && (!payNow.value || pay.part)) out.walkin = 'errors.WALKIN_DEBT';
  // The price preview must be back (and fine) before saving; only worth saying once the fields are right
  if (!Object.values(out).some(Boolean)) {
    if (quoteError.value) out.quote = { text: quoteError.value };
    else if (quoting.value || !quote.value) out.quote = { text: t('sales.quoting') };
  }
  return out;
});

// A part payment, or a non-agent sale left unpaid, leaves a debt: show taken / total / still owed once more
// before saving (agents pay in instalments, so their unpaid bills are normal and not asked about)
const unpaidRetail = computed(() => !payNow.value && !!quote.value && quote.value.totals.grand_total > 0 && customer.value?.category !== 'AGENT');
const confirmRows = computed(() => {
  const total = quote.value?.totals.grand_total ?? 0;
  const taken = payNow.value ? pay.amount || 0 : 0;
  return [
    { label: t('sales.grandTotal'), amount: total },
    { label: t('pay.taken'), amount: taken },
    { label: t('pay.stillOwed'), amount: total - taken, strong: true },
  ];
});
async function trySave() {
  // already a bill for this customer that day? ask before a second one
  saving.value = true;
  error.value = '';
  try {
    const tanks = validItems.value.filter((i) => ['WATER', 'FILL'].includes(products.items.value.find((p) => p.id === i.product_id)?.kind))
      .reduce((s, i) => s + i.qty, 0);
    if (!(await risk.value.ask([oldDate(form.sale_date), await manyTanks(customer.value, tanks, agentNow.value?.ready)]))) return;
    if (!(await repeat.value.check('sale', customer.value, form.sale_date))) return;
  } catch (err) {
    error.value = toMessage(err);
    return;
  } finally {
    saving.value = false;
  }
  if ((payNow.value && pay.part) || unpaidRetail.value) confirming.value = true;
  else save();
}

async function save() {
  saving.value = true;
  error.value = '';
  try {
    const payload = { ...body.value };
    if (payNow.value) payload.payment = { method: pay.method, money_account_id: pay.money_account_id, amount: pay.amount, ...(backDated.value && { paid_at: pay.paid_on === today ? nowLocalInput() : `${pay.paid_on}T12:00` }) };
    const sale = await api('/sales', { method: 'POST', body: payload });
    emit('saved', sale);
    emit('update:modelValue', false);
  } catch (err) {
    if (String(err.code).startsWith('AGENT_TANKS_')) tanksRefused.value = true;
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
.pay-toggle {
  width: 100%;
  margin-bottom: var(--sp-3);
}
.pay-toggle .v-btn {
  flex: 1 1 0;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0 var(--sp-3);
}
.kind-toggle {
  height: 48px;
  margin-bottom: var(--sp-4);
}
.kind-toggle .v-btn {
  min-width: 0;
  padding-inline: var(--sp-2);
}
.span-2 {
  grid-column: span 2;
}
.form-grid.brief .span-2 {
  grid-column: 1 / -1;
}
.date-brief {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2);
  margin-bottom: var(--sp-3);
}
.stepper {
  display: grid;
  grid-template-columns: 56px minmax(0, 160px) 56px;
  gap: var(--sp-3);
  align-items: start;
  margin-top: var(--sp-1);
}
.stepper .v-btn {
  width: 56px;
  height: 56px;
  border-radius: var(--r-sm);
  border-color: var(--c-border-strong);
}
.stepper :deep(input) {
  min-height: 56px;
  text-align: center;
  font-size: var(--fs-xl);
  font-weight: 600;
}
.walkin-note {
  margin: calc(-1 * var(--sp-1)) 0 var(--sp-3);
  font-size: var(--fs-sm);
}
.pay-toggle.tall {
  height: 52px;
}
.swap-brief {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  margin-bottom: var(--sp-4);
}
.swap-brief .v-icon {
  color: var(--c-primary);
}
.swap-brief > span:not(.v-chip) {
  flex: 1 1 200px;
}
.swap-brief .v-btn {
  min-height: 40px;
}
/* An agent's tanks at the plant, shown on pick */
.agent-now {
  display: flex;
  gap: var(--sp-2);
  align-items: flex-start;
  margin: calc(-1 * var(--sp-2)) 0 var(--sp-3);
  padding: var(--sp-2) var(--sp-3);
  border-radius: var(--r-sm);
  background: var(--c-surface-2);
  font-size: var(--fs-sm);
}
.agent-now .v-icon {
  margin-top: 2px;
  color: var(--c-primary);
}
/* What the picked customer already owes and holds, before anything is typed */
.cust-now {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-1) var(--sp-4);
  margin: calc(-1 * var(--sp-2)) 0 var(--sp-3);
  font-size: var(--fs-sm);
}
@media (max-width: 700px) {
  .form-grid {
    grid-template-columns: 1fr 1fr;
  }
}
.item-row {
  display: flex;
  gap: var(--sp-2);
  align-items: flex-start;
  margin-bottom: var(--sp-2);
}
.item-row > .v-btn {
  margin-top: 6px;
}
.item-product {
  flex: 1 1 auto;
  min-width: 0;
}
.item-qty {
  flex: 0 0 104px;
}
@media (max-width: 600px) {
  .item-row {
    flex-wrap: wrap;
    padding-bottom: var(--sp-2);
    border-bottom: 1px solid var(--c-border);
  }
  .item-product {
    flex-basis: 100%;
  }
  .item-qty {
    flex: 1 1 0;
  }
}
.channel-from {
  display: flex;
  align-items: center;
  gap: var(--sp-1);
  margin-top: var(--sp-1);
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
}
.quote {
  margin: var(--sp-4) 0;
  padding: var(--sp-3) var(--sp-4);
  background: var(--c-bg);
  border-radius: var(--r-md);
  min-height: 48px;
}
.quote-hint {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  min-height: 24px;
  color: var(--c-text-muted);
  font-size: var(--fs-sm);
}
.quote-table {
  background: transparent;
}
.stored-line {
  color: var(--c-text-muted);
}
.stored-missing {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  flex-wrap: wrap;
  padding: var(--sp-2) var(--sp-3);
  margin-bottom: var(--sp-2);
  border-left: 3px solid var(--c-warning);
  background: var(--c-warning-soft);
  border-radius: var(--r-sm, 6px);
  font-size: var(--fs-sm);
}
.stored-missing .grow {
  flex: 1 1 220px;
  min-width: 0;
}
.bonus-line {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  color: var(--c-primary);
  font-size: var(--fs-sm);
  margin-bottom: var(--sp-2);
}
.totals {
  margin-top: var(--sp-2);
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--sp-1);
}
.total-row {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  font-size: var(--fs-sm);
}
.discount {
  width: 140px;
}
.pay-box {
  margin-top: var(--sp-2);
}
.grand {
  font-size: var(--fs-lg);
  font-weight: 600;
  color: var(--c-navy);
}
</style>
