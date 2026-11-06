<template>
  <div>
    <PageHeader :title="t('nav.customers')" :subtitle="t('customers.subtitle')" />
    <v-card>
      <MasterCrud
        ref="crud"
        entity="customers"
        :title="t('customers.one')"
        icon="mdi-account-group-outline"
        write-permission="customers.manage"
        :fields="fields"
        :extra-headers="[{ title: '', key: 'actions', align: 'end', sortable: false }]"
        :form-extras="['province_id', 'district_id']"
        :dialog-width="760"
      >
        <template #field-village_id="{ form }">
          <AreaPicker v-model="form.village_id" :province-id="form.province_id" :district-id="form.district_id" />
        </template>
        <template #row-actions="{ item }">
          <span class="row-actions">
            <v-btn size="small" variant="text" prepend-icon="mdi-tag-outline" @click.stop="priceFor = item">{{ t('customers.prices') }}</v-btn>
            <v-btn v-if="item.category === 'RETAIL'" size="small" variant="text" prepend-icon="mdi-water-outline" @click.stop="tankFor = item">{{ t('tanks.button') }}</v-btn>
          </span>
        </template>
      </MasterCrud>
    </v-card>

    <v-dialog :model-value="!!priceFor" max-width="640" scrollable @update:model-value="!$event && (priceFor = null)">
      <v-card v-if="priceFor">
        <v-card-title class="dlg-title d-flex align-center">
          {{ t('customers.prices') }} · {{ priceFor.name }}
          <v-spacer />
          <v-btn icon="mdi-close" variant="text" size="small" :aria-label="t('common.close')" @click="priceFor = null" />
        </v-card-title>
        <v-card-text>
          <p class="text-muted hint">{{ t('customers.priceHint') }}</p>
          <v-alert v-if="priceError" type="error" density="compact" class="mb-3">{{ priceError }}</v-alert>
          <div v-if="auth.can('customers.manage')" class="price-form">
            <v-select v-model="newPrice.product_id" :items="sellable" item-title="name" item-value="id" :label="t('sales.product')" density="compact" hide-details />
            <v-text-field v-model.number="newPrice.price" type="number" min="0" :label="t('sales.unitPrice')" :suffix="t('common.kip')" density="compact" hide-details />
            <v-text-field v-model="newPrice.effective_from" type="date" :label="t('customers.effectiveFrom')" density="compact" hide-details />
            <v-btn color="primary" variant="flat" :loading="priceSaving" :disabled="!newPrice.product_id || !Number.isInteger(newPrice.price) || !newPrice.effective_from" @click="savePrice">{{ t('common.save') }}</v-btn>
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
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import PageHeader from '@/components/PageHeader.vue';
import MasterCrud from '@/components/MasterCrud.vue';
import AreaPicker from '@/components/AreaPicker.vue';
import TankDialog from '@/components/customers/TankDialog.vue';
import { kip, shortDate, todayISO } from '@/utils/format';

const { t } = useI18n();
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const products = useLookup('products');

const categoryOptions = (tt) => [
  { value: 'AGENT', title: tt('customers.agent') },
  { value: 'RETAIL', title: tt('customers.retail') },
];
const fields = [
  { key: 'code', label: 'master.code', column: true, readonly: true },
  { key: 'name', label: 'master.name', column: true, required: true },
  { key: 'category', label: 'customers.category', options: categoryOptions, column: true, filter: true, required: true, default: 'RETAIL' },
  { key: 'phone', label: 'master.phone', column: true },
  { key: 'village_id', type: 'slot', label: 'places.village' },
  { key: 'place', label: 'customers.place', column: true, display: true, format: (c) => [c.village, c.district].filter(Boolean).join(', ') },
  { key: 'deposit_required', label: 'tanks.depositRequired', type: 'bool', hint: 'tanks.depositRequiredHint' },
  { key: 'tanks_held', label: 'tanks.held', type: 'int', column: true, display: true, blankZero: true },
  { key: 'delivery_seq', label: 'customers.deliverySeq', type: 'int', hint: 'customers.deliverySeqHint' },
  { key: 'bonus_bp', label: 'customers.bonus', type: 'bp', hint: 'customers.bonusHint', default: 0 },
  { key: 'address', label: 'customers.address', wide: true },
  { key: 'lat', label: 'customers.lat', hint: 'customers.locationHint' },
  { key: 'lng', label: 'customers.lng' },
  { key: 'note', label: 'common.note', wide: true },
  { key: 'balance_due', label: 'customers.balanceDue', type: 'lak', column: true, display: true, blankZero: true },
];

const priceFor = ref(null);
const tankFor = ref(null);
const crud = ref(null);
const prices = ref([]);
const pricesLoading = ref(false);
const priceError = ref('');
const priceSaving = ref(false);
const newPrice = reactive({ product_id: null, price: null, effective_from: todayISO() });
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
  loadPrices();
});

async function savePrice() {
  priceSaving.value = true;
  priceError.value = '';
  try {
    await api(`/customers/${priceFor.value.id}/prices`, { method: 'POST', body: { ...newPrice } });
    notify.success(t('common.saved'));
    newPrice.price = null;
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
