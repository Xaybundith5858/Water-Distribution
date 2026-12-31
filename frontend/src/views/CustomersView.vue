<template>
  <div>
    <PageHeader :title="t('nav.customers')" :subtitle="t('customers.subtitle')">
      <v-btn v-if="auth.can('customers.manage')" color="primary" variant="flat" :prepend-icon="ICON.add" @click="crud?.add()">{{ t('customers.add') }}</v-btn>
      <v-btn v-if="auth.can('customers.manage')" variant="outlined" :prepend-icon="ICON.upload" @click="importOpen = true">{{ t('import.button') }}</v-btn>
      <ExportButton path="/master/customers" :filters="crud?.filters || {}" :name="t('nav.customers')" :columns="exportCols" />
    </PageHeader>
    <v-alert v-if="dupes.length" type="warning" density="compact" class="mb-3" icon="mdi-account-multiple-check-outline">
      <div class="dupe-bar">
        <span>{{ t('dupes.found', { n: dupes.length }) }}</span>
        <v-btn size="small" variant="outlined" color="warning" @click="dupesOpen = true">{{ t('dupes.view') }}</v-btn>
      </div>
    </v-alert>
    <v-card>
      <MasterCrud
        ref="crud"
        :labelled-actions="worded"
        entity="customers"
        :title="t('customers.one')"
        icon="mdi-account-group-outline"
        write-permission="customers.manage"
        :fields="fields"
        :extra-headers="[{ title: '', key: 'actions', align: 'end', sortable: false }]"
        :form-extras="['province_id', 'district_id']"
        :dialog-width="760"
        header-add
        :mobile-keys="['name', 'phone', 'place', 'tanks_held', 'balance_due']"
        @saved="loadDupes"
      >
        <template #field-village_id="{ form }">
          <AreaPicker v-model="form.village_id" :province-id="form.province_id" :district-id="form.district_id" />
        </template>
        <template #field-opening_tanks="{ form, check }">
          <OpeningTanks
            v-model:tanks="form.opening_tanks"
            v-model:deposit="form.opening_deposit"
            :category="form.category"
            :deposit-required="form.deposit_required"
            :tanks-error="check.msg('opening_tanks')"
            :deposit-error="check.msg('opening_deposit')"
          />
        </template>
        <template #field-lat="{ form, check }">
          <GpsPin v-model:lat="form.lat" v-model:lng="form.lng" :lat-error="check.msg('lat')" :lng-error="check.msg('lng')" />
        </template>
        <template #row-actions="{ item }">
          <!-- wide screens: buttons with words (icons alone were a guess); tablets keep icons + tooltip for room -->
          <!-- the two that not every row has come first, so the ones every row has stand in unbroken columns at the right -->
          <!-- directions to the house: only on customers with a map pin; the word needs a phone card or a wide screen, else it pushes the table over -->
          <RowAction v-if="item.lat != null && item.lng != null" :icon="ICON.navigate" :tip="t('delivery.navigate')" label-on-phone :labelled="navWorded" :href="routeLink(item.lat, item.lng)" />
          <RowAction v-else ghost :icon="ICON.navigate" :tip="t('delivery.navigate')" label-on-phone :labelled="navWorded" />
          <RowAction v-if="item.category === 'RETAIL'" :icon="ICON.tanks" :tip="worded ? t('common.tanks') : t('tanks.title')" label-on-phone :labelled="worded" @click="tankFor = item" />
          <RowAction v-else ghost :icon="ICON.tanks" :tip="worded ? t('common.tanks') : t('tanks.title')" label-on-phone :labelled="worded" />
          <RowAction v-if="canPay && item.balance_due > 0" :icon="ICON.payment" :tip="t('dashboard.actPay')" label-on-phone :labelled="worded" :to="{ name: 'payments', query: { customer: item.id, back: '/customers' } }" />
          <RowAction v-else-if="canPay" ghost :icon="ICON.payment" :tip="t('dashboard.actPay')" label-on-phone :labelled="worded" />
          <RowAction :icon="ICON.price" :tip="t('customers.prices')" label-on-phone :labelled="worded" @click="priceFor = item" />
        </template>
      </MasterCrud>
    </v-card>

    <v-dialog :model-value="!!priceFor" max-width="640" scrollable @update:model-value="!$event && (priceFor = null)">
      <v-card v-if="priceFor">
        <DialogHeader :title="`${t('customers.prices')} · ${priceFor.name}`" :icon="ICON.price" @close="priceFor = null" />
        <v-card-text>
          <p class="text-muted hint">{{ t('customers.priceHint') }}</p>
          <v-alert v-if="priceError" type="error" density="compact" class="mb-3">{{ priceError }}</v-alert>
          <div v-if="auth.can('customers.manage')" class="price-form">
            <v-select v-model="newPrice.product_id" :items="sellable" item-title="name" item-value="id" :label="req(t('sales.product'))" density="compact" hide-details="auto" :error-messages="priceCheck.msg('product_id')" />
            <KipField v-model.number="newPrice.price" :label="req(t('sales.unitPrice'))" :suffix="t('common.kip')" density="compact" hide-details="auto" :error-messages="priceCheck.msg('price')" />
            <DateField v-model="newPrice.effective_from" :label="req(t('customers.effectiveFrom'))" density="compact" hide-details="auto" :error-messages="priceCheck.msg('effective_from')" />
            <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="priceSaving" @click="priceCheck.submit(savePrice)">{{ t('common.save') }}</v-btn>
          </div>
          <v-table density="compact">
            <thead>
              <tr><th>{{ t('sales.product') }}</th><th>{{ t('customers.effectiveFrom') }}</th><th class="num">{{ t('sales.unitPrice') }}</th></tr>
            </thead>
            <tbody>
              <tr v-for="p in prices" :key="p.id" :class="{ old: !isCurrent(p) }">
                <td>{{ p.product.name }}</td>
                <td>{{ shortDate(p.effective_from) }}<v-chip v-if="isCurrent(p)" size="x-small" color="success" variant="tonal" label class="ml-2">{{ t('customers.current') }}</v-chip></td>
                <td class="num">{{ kip(p.price) }}</td>
              </tr>
              <tr v-if="!prices.length && !pricesLoading"><td colspan="3" class="text-muted">{{ t('customers.noPrices') }}</td></tr>
            </tbody>
          </v-table>
        </v-card-text>
      </v-card>
    </v-dialog>

    <TankDialog :customer="tankFor" @close="tankFor = null" @changed="crud?.reload()" />
    <ImportDialog v-model="importOpen" @done="crud?.reload(); loadDupes()" />
    <DuplicatesDialog v-model="dupesOpen" :groups="dupes" :can-edit="auth.can('customers.manage')" @edit="editDupe" />
  </div>
</template>

<script setup>
import KipField from '@/components/KipField.vue';
import { useFormCheck, need, wholeNumber, numberIn } from '@/composables/useFormCheck';
import { computed, reactive, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { AGENT_BONUS_BP } from '@/utils/bonusRate';
import { routeLink } from '@/utils/geo';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import PageHeader from '@/components/PageHeader.vue';
import MasterCrud from '@/components/MasterCrud.vue';
import AreaPicker from '@/components/AreaPicker.vue';
import TankDialog from '@/components/customers/TankDialog.vue';
import OpeningTanks from '@/components/customers/OpeningTanks.vue';
import GpsPin from '@/components/customers/GpsPin.vue';
import ImportDialog from '@/components/customers/ImportDialog.vue';
import ExportButton from '@/components/ExportButton.vue';
import DuplicatesDialog from '@/components/customers/DuplicatesDialog.vue';
import { kip, shortDate, todayISO, req } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import RowAction from '@/components/RowAction.vue';

const { t } = useI18n();
const { lgAndUp, width } = useDisplay();
// row buttons carry words from 600px up: below 1280 the code, type and place columns move under the name to make room
const worded = computed(() => lgAndUp.value || width.value >= 600);
const navWorded = computed(() => width.value >= 1500);
const auth = useAuthStore();
const canPay = auth.can('payments.create');
const notify = useNotifyStore();
const toMessage = useApiError();
const products = useLookup('products');

const categoryOptions = (tt) => [
  { value: 'AGENT', title: tt('customers.agent') },
  { value: 'RETAIL', title: tt('customers.retail') },
];
const fields = [
  { key: 'code', label: 'master.code', column: true, readonly: true, tabletHide: true },
  { key: 'name', label: 'master.name', column: true, required: true, phoneSub: (c) => c.code,
    // tablets: the hidden code, type and place columns as one small line under the name
    tabletSub: (c, tr) => [c.code, c.category === 'AGENT' ? tr('customers.agent') : '', [c.village, c.district].filter(Boolean).join(', ')].filter(Boolean).join(' · ') },
  { key: 'category', label: 'customers.category', options: categoryOptions, column: true, filter: true, required: true, default: 'RETAIL', tabletHide: true,
    // the server refuses both cases too (CUSTOMER_HAS_SALES, CUSTOMER_HAS_TANKS)
    locked: (c, tr) => (c.has_bills ? tr('customers.typeHasBills') : c.tanks_held || c.deposit_balance || c.tanks_stored || c.tanks_ready ? tr('customers.typeHasTanks') : ''),
    // a customer made an agent starts at the usual 12% (the form holds percent); an agent made a customer has no rate
    onPick: (v, form, c) => { if (c) form.bonus_bp = v !== 'AGENT' ? 0 : (c.category === 'AGENT' ? c.bonus_bp : AGENT_BONUS_BP) / 100; } },
  { key: 'phone', label: 'master.phone', column: true, type: 'phone' },
  { key: 'village_id', type: 'slot', label: 'places.village' },
  { key: 'place', label: 'customers.place', column: true, display: true, format: (c) => [c.village, c.district].filter(Boolean).join(', '), parts: (c) => [c.village, c.district].filter(Boolean), tabletHide: true },
  { key: 'deposit_required', label: 'tanks.depositRequired', type: 'bool' },
  { key: 'opening_tanks', label: 'tanks.openingTanks', type: 'slot', createOnly: true, rule: (v, c) => c.category === 'RETAIL' && wholeNumber(v, { min: 0, max: 100000, required: false }) },
  { key: 'opening_deposit', label: 'tanks.depositHeld', createOnly: true, hidden: true, rule: (v, c) => c.category === 'RETAIL' && c.deposit_required && wholeNumber(v, { min: 0, required: false }) },
  { key: 'tanks_held', label: 'tanks.held', type: 'int', column: true, display: true, blankZero: true },
  { key: 'delivery_seq', label: 'customers.deliverySeq', type: 'int' },
  // the 12% free tanks are an agents' rule: a retail customer never sees or gets it, a new agent starts at 12
  { key: 'bonus_bp', label: 'customers.bonus', type: 'bp', default: AGENT_BONUS_BP, showIf: (c) => c.category === 'AGENT' },
  { key: 'address', label: 'customers.address', wide: true },
  // the house's map pin: one GPS tap at the door (GpsPin), numbers typed only as a fallback
  { key: 'lat', label: 'customers.lat', type: 'slot', rule: (v) => numberIn(v, -90, 90) },
  { key: 'lng', label: 'customers.lng', hidden: true, rule: (v) => numberIn(v, -180, 180) },
  { key: 'note', label: 'common.note', wide: true },
  { key: 'balance_due', label: 'customers.balanceDue', type: 'lak', column: true, display: true, blankZero: true },
];

const importOpen = ref(false);
// Customers that may be one person entered twice (same phone, or same name in one village)
const dupes = ref([]);
const dupesOpen = ref(false);
async function loadDupes() {
  try {
    dupes.value = (await api('/customers/duplicates')).data;
  } catch {
    dupes.value = []; // a hint only: the list page shows its own load error
  }
}
loadDupes();
async function editDupe(c) {
  dupesOpen.value = false;
  crud.value?.edit(await api(`/master/customers/${c.id}`));
}
const yesNo = (v) => (v ? '✓' : '');
const exportCols = computed(() => [
  { title: t('master.code'), value: (c) => c.code },
  { title: t('master.name'), value: (c) => c.name },
  { title: t('customers.category'), value: (c) => t(c.category === 'AGENT' ? 'customers.agent' : 'customers.retail') },
  { title: t('master.phone'), value: (c) => c.phone },
  { title: t('import.col.district'), value: (c) => c.district },
  { title: t('import.col.village'), value: (c) => c.village },
  { title: t('customers.address'), value: (c) => c.address },
  { title: t('customers.deliverySeq'), value: (c) => c.delivery_seq },
  { title: t('customers.bonus'), value: (c) => (c.bonus_bp ? c.bonus_bp / 100 : null) },
  { title: t('tanks.depositRequired'), value: (c) => yesNo(c.deposit_required) },
  { title: t('tanks.held'), value: (c) => c.tanks_held },
  { title: t('tanks.depositHeld'), value: (c) => c.deposit_balance },
  { title: t('customers.balanceDue'), value: (c) => c.balance_due },
  { title: t('common.note'), value: (c) => c.note },
]);
const priceFor = ref(null);
const tankFor = ref(null);
const crud = ref(null);
const prices = ref([]);
const pricesLoading = ref(false);
const priceError = ref('');
const priceSaving = ref(false);
const newPrice = reactive({ product_id: null, price: null, effective_from: todayISO() });
const priceCheck = useFormCheck(() => ({
  product_id: need(newPrice.product_id),
  price: wholeNumber(newPrice.price, { min: 0 }),
  effective_from: need(newPrice.effective_from),
}));
const sellable = computed(() => products.items.value.filter((p) => p.is_sellable));
const today = todayISO();

// The price in effect today is the latest effective_from on or before today, per product
const currentIds = computed(() => {
  const ids = new Set();
  const seen = new Set();
  for (const p of prices.value) {
    if (p.effective_from <= today && !seen.has(p.product_id)) {
      ids.add(p.id);
      seen.add(p.product_id);
    }
  }
  return ids;
});
const isCurrent = (p) => currentIds.value.has(p.id);

async function loadPrices() {
  pricesLoading.value = true;
  priceError.value = '';
  try {
    prices.value = (await api(`/customers/${priceFor.value.id}/prices`)).data;
  } catch (err) {
    priceError.value = toMessage(err);
  } finally {
    pricesLoading.value = false;
  }
}
watch(priceFor, (c) => {
  prices.value = [];
  if (!c) return;
  const kind = c.category === 'AGENT' ? 'FILL' : 'WATER';
  Object.assign(newPrice, { product_id: sellable.value.find((p) => p.kind === kind)?.id ?? null, price: null, effective_from: today });
  priceCheck.reset();
  loadPrices();
});

async function savePrice() {
  priceSaving.value = true;
  priceError.value = '';
  try {
    await api(`/customers/${priceFor.value.id}/prices`, { method: 'POST', body: { ...newPrice } });
    notify.success(t('common.saved'));
    newPrice.price = null;
    priceCheck.reset();
    await loadPrices();
  } catch (err) {
    priceError.value = toMessage(err);
  } finally {
    priceSaving.value = false;
  }
}
</script>

<style scoped>
.hint {
  font-size: var(--fs-xs);
}
.dupe-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.price-form {
  display: grid;
  grid-template-columns: 2fr 1.3fr 1.3fr auto;
  gap: var(--sp-2);
  align-items: center;
  margin-bottom: var(--sp-4);
}
@media (max-width: 600px) {
  .price-form {
    grid-template-columns: 1fr 1fr;
  }
}
.old td {
  color: var(--c-text-muted);
}
</style>
