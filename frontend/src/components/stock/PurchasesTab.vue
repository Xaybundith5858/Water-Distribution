<template>
  <div>
    <div class="filter-bar">
      <DateField v-model="list.filters.date_from" :label="t('common.from')" density="compact" hide-details />
      <DateField v-model="list.filters.date_to" :label="t('common.to')" density="compact" hide-details />
      <v-select v-model="list.filters.supplier_id" :items="suppliers.items.value" item-title="name" item-value="id" :label="t('purchases.supplier')" density="compact" hide-details clearable />
      <v-select v-model="list.filters.status" :items="statusItems" :label="t('common.status')" density="compact" hide-details clearable />
    </div>
    <v-alert v-if="list.error.value" type="error" density="compact" class="ma-4">{{ list.error.value }}</v-alert>
    <div v-if="listSum" class="summary-strip" aria-live="polite">
      <span>{{ t('ux.countItems') }}<b>{{ listSum.count.toLocaleString('en-US') }}</b></span>
      <span>{{ t('ux.salesTotal') }}<b>{{ kip(listSum.total) }}</b></span>
      <span v-if="listSum.voided" class="text-muted">{{ t('ux.voidedItems', { n: listSum.voided }) }}</span>
    </div>
    <v-data-table-server
      v-model:page="list.page.value"
      :items-per-page="list.limit"
      :items-per-page-options="[list.limit]"
      :headers="headers"
      :items="list.rows.value"
      :items-length="list.total.value"
      :loading="list.loading.value"
      class="row-click row-open"
      density="comfortable"
      v-key-rows
      @click:row="(_, { item }) => openDetail(item)"
    >
      <template #item.purchased_at="{ item }">
        <div>{{ shortDate(item.purchased_at) }}</div>
        <div class="text-muted sub">{{ item.purchase_no }}</div>
      </template>
      <template #item.supplier="{ item }">{{ item.supplier?.name }}</template>
      <template #item.account="{ item }">{{ item.account.name }}</template>
      <template #item.total="{ item }">
        <span class="num" :class="{ struck: item.status === 'VOID' }">{{ kip(item.total) }}</span>
        <div v-if="item.currency !== 'LAK'" class="text-muted sub num">{{ item.foreign_amount }} {{ item.currency }}</div>
      </template>
      <template #item.status="{ value }"><StatusChip v-if="value !== 'ACTIVE'" :value="value" /></template>
      <template #no-data>
        <EmptyState icon="mdi-cart-outline" :title="t('purchases.emptyTitle')" :body="t('purchases.emptyBody')" />
      </template>
    </v-data-table-server>

    <!-- New purchase -->
    <v-dialog :fullscreen="xs" v-model="formOpen" max-width="720" persistent>
      <v-card>
        <DialogHeader :title="t('purchases.new')" :subtitle="t('dlg.purchase')" :icon="ICON.purchase" :disabled="saving" @close="formOpen = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="formError" type="error" density="compact" class="mb-3">{{ formError }}</v-alert>
          <div class="grid-3">
            <DateField v-model="form.purchased_at" warn-old :label="`${t('common.date')} *`" :max="today" :error-messages="check.msg('purchased_at')" />
            <v-select v-model="form.supplier_id" :items="suppliers.items.value" item-title="name" item-value="id" :label="t('purchases.supplier')" clearable />
            <v-select v-model="form.category_id" :items="categories.items.value" item-title="name" item-value="id" :label="`${t('purchases.category')} *`" :error-messages="check.msg('category_id')" />
          </div>

          <div class="items-head text-muted">{{ t('sales.items') }}</div>
          <div v-for="(it, i) in form.items" :key="it.key" class="item-row">
            <v-select v-model="it.product_id" :items="productItems" item-title="title" item-value="value" :label="req(t('sales.product'))" density="compact" hide-details="auto" class="prod" :error-messages="check.msg(`p${i}`)" />
            <v-text-field v-model="it.qty" type="number" min="1" :label="req(t('sales.qty'))" density="compact" hide-details="auto" class="small" :error-messages="check.msg(`q${i}`)" />
            <KipField v-model="it.unit_cost" :label="req(t('purchases.unitCost'))" :suffix="t('common.kip')" density="compact" hide-details="auto" class="small" :error-messages="check.msg(`c${i}`)" />
            <span class="num line">{{ lineTotal(it) === null ? '' : kip(lineTotal(it)) }}</span>
            <v-btn icon="mdi-close" variant="text" size="small" :disabled="form.items.length === 1" :aria-label="t('common.remove')" @click="form.items.splice(i, 1)" />
          </div>
          <v-btn variant="text" size="small" prepend-icon="mdi-plus" class="mb-3" @click="addItem">{{ t('sales.addItem') }}</v-btn>

          <div class="grid-3">
            <v-select v-model="form.money_account_id" :items="accounts.items.value" item-title="name" item-value="id" :label="`${t('expenses.paidFrom')} *`" :error-messages="check.msg('money_account_id', fundsMsg)" />
            <v-select v-model="form.currency" :items="['LAK', 'THB', 'USD']" :label="t('expenses.currency')" />
            <v-text-field v-if="form.currency !== 'LAK'" v-model="form.foreign_amount" :label="`${t('expenses.foreignAmount')} *`" :suffix="form.currency" :error-messages="check.msg('foreign_amount')" />
          </div>
          <v-text-field v-model="form.note" :label="t('common.note')" />
          <div class="total-row">
            <span class="text-muted">{{ t('purchases.total') }}</span>
            <span class="num strong big">{{ kip(total ?? 0) }} {{ t('common.kip') }}</span>
          </div>
          <p class="text-muted hint">{{ t('purchases.hint') }}</p>
        </v-card-text>
        <v-card-actions>
          <span class="req-note">{{ t('check.requiredNote') }}</span>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="formOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(save)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Detail -->
    <v-dialog v-model="detailOpen" max-width="560">
      <v-card>
        <DialogHeader :title="detail?.purchase_no || ''" :icon="ICON.purchase" @close="detailOpen = false" />
        <v-card-text class="pt-2">
          <v-alert v-if="detailError" type="error" density="compact">{{ detailError }}</v-alert>
          <v-skeleton-loader v-else-if="!detail" type="table" />
          <template v-else>
            <div class="meta">
              <div><span class="text-muted">{{ t('common.date') }}</span> {{ shortDate(detail.purchased_at) }}</div>
              <div v-if="detail.supplier"><span class="text-muted">{{ t('purchases.supplier') }}</span> {{ detail.supplier.name }}</div>
              <div><span class="text-muted">{{ t('expenses.paidFrom') }}</span> {{ detail.account.name }}</div>
              <div v-if="detail.expense"><span class="text-muted">{{ t('purchases.expense') }}</span> {{ detail.expense.expense_no }}</div>
              <div><StatusChip :value="detail.status" /> <span v-if="detail.void_reason" class="text-muted">{{ detail.void_reason }}</span></div>
            </div>
            <v-table density="compact">
              <thead>
                <tr><th>{{ t('sales.product') }}</th><th class="num">{{ t('sales.qty') }}</th><th class="num">{{ t('purchases.unitCost') }}</th><th class="num">{{ t('common.total') }}</th></tr>
              </thead>
              <tbody>
                <tr v-for="it in detail.items" :key="it.id">
                  <td>{{ it.product.name }}</td>
                  <td class="num">{{ qty(it.qty) }} {{ it.product.unit }}</td>
                  <td class="num">{{ kip(it.unit_cost) }}</td>
                  <td class="num">{{ kip(it.line_total) }}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr><td colspan="3">{{ t('purchases.total') }}</td><td class="num strong">{{ kip(detail.total) }}</td></tr>
              </tfoot>
            </v-table>
            <p v-if="detail.note" class="text-muted mt-2">{{ detail.note }}</p>
          </template>
        </v-card-text>
        <v-card-actions>
          <v-btn v-if="detail?.status === 'ACTIVE'" color="error" variant="text" @click="voidTarget = detail">{{ t('purchases.void') }}</v-btn>
          <v-spacer />
          <v-btn variant="text" @click="detailOpen = false">{{ t('common.close') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <VoidDialog :model-value="!!voidTarget" :title="t('purchases.voidTitle', { no: voidTarget?.purchase_no })" :action="doVoid" @update:model-value="!$event && (voidTarget = null)" @done="onVoided" />
  </div>
</template>

<script setup>
import { useDisplay } from 'vuetify';
import { useAuthStore } from '@/stores/auth';
import { accountToPayFrom } from '@/utils/accounts';
import KipField from '@/components/KipField.vue';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useListSum } from '@/composables/useListSum';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { useFunds } from '@/composables/useFunds';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import { addDays, kip, qty, shortDate, todayISO, req } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';

const emit = defineEmits(['changed']);
const { t } = useI18n();
const { xs } = useDisplay(); // data-entry dialogs fill a phone screen, like the sale and wash forms
const notify = useNotifyStore();
const toMessage = useApiError();
const today = todayISO();
const suppliers = useLookup('suppliers');
const categories = useLookup('expense-categories');
const accounts = useLookup('money-accounts');
const products = useLookup('products');

const list = useList('/purchases', { date_from: addDays(today, -6), date_to: today, supplier_id: null, status: null });

// Strip above the table: every purchase the filters match (void ones not counted)
const listSum = useListSum(list, '/purchases', (rows) => {
  const live = rows.filter((r) => r.status !== 'VOID');
  const add = (k) => live.reduce((a, r) => a + Number(r[k] || 0), 0);
  return { count: live.length, voided: rows.length - live.length, total: add('total') };
});
onMounted(list.load);

const statusItems = computed(() => ['ACTIVE', 'VOID'].map((v) => ({ value: v, title: t(`status.${v}`) })));
const headers = computed(() => [
  { title: t('common.date'), key: 'purchased_at', sortable: false },
  { title: t('purchases.supplier'), key: 'supplier', sortable: false },
  { title: t('expenses.paidFrom'), key: 'account', sortable: false },
  { title: t('purchases.total'), key: 'total', align: 'end', sortable: false },
  { title: t('common.status'), key: 'status', sortable: false },
]);
const productItems = computed(() => products.items.value.filter((p) => p.is_active !== false).map((p) => ({ value: p.id, title: `${p.name} (${p.unit})` })));

const formOpen = ref(false);
const saving = ref(false);
const formError = ref('');
const form = reactive({ items: [] });
let key = 0;
const newItem = () => ({ key: ++key, product_id: null, qty: '', unit_cost: '' });
const addItem = () => form.items.push(newItem());

function openForm() {
  const material = categories.items.value.find((c) => c.code === 'MATERIAL');
  Object.assign(form, { purchased_at: today, supplier_id: null, category_id: material?.id ?? null, money_account_id: accountToPayFrom(accounts.items.value, useAuthStore().user?.employee?.id ?? null), currency: 'LAK', foreign_amount: '', note: '', items: [newItem()] });
  formError.value = '';
  check.reset();
  formOpen.value = true;
}

const whole = (v) => (/^\d+$/.test(String(v).trim()) ? Number(v) : null);
const lineTotal = (it) => (whole(it.qty) !== null && whole(it.unit_cost) !== null ? whole(it.qty) * whole(it.unit_cost) : null);
const total = computed(() => (form.items.every((it) => lineTotal(it) !== null) ? form.items.reduce((s, it) => s + lineTotal(it), 0) : null));
const shortOf = useFunds();
const fundsMsg = computed(() => shortOf(accounts.items.value.find((a) => a.id === form.money_account_id), total.value));
const check = useFormCheck(() => {
  const out = {
    purchased_at: need(form.purchased_at),
    category_id: need(form.category_id),
    money_account_id: need(form.money_account_id),
    foreign_amount: form.currency !== 'LAK' && need(form.foreign_amount),
  };
  const seen = new Set();
  form.items.forEach((it, i) => {
    out[`p${i}`] = need(it.product_id) || (seen.has(it.product_id) && 'sameProduct');
    seen.add(it.product_id);
    out[`q${i}`] = wholeNumber(it.qty);
    out[`c${i}`] = wholeNumber(it.unit_cost, { min: 0 });
  });
  if (!Object.values(out).some(Boolean)) {
    if (!(total.value > 0)) out.total = 'totalZero';
    else if (fundsMsg.value) out.funds = { text: fundsMsg.value };
  }
  return out;
});

async function save() {
  saving.value = true;
  formError.value = '';
  try {
    const body = {
      purchased_at: form.purchased_at, supplier_id: form.supplier_id || undefined, category_id: form.category_id,
      money_account_id: form.money_account_id, currency: form.currency,
      foreign_amount: form.currency === 'LAK' ? undefined : String(form.foreign_amount).trim(),
      note: form.note.trim() || undefined,
      items: form.items.map((it) => ({ product_id: it.product_id, qty: whole(it.qty), unit_cost: whole(it.unit_cost) })),
    };
    const p = await api('/purchases', { method: 'POST', body });
    formOpen.value = false;
    notify.success(t('purchases.saved', { no: p.purchase_no }));
    list.load();
    emit('changed');
  } catch (err) {
    formError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}

const detailOpen = ref(false);
const detail = ref(null);
const detailError = ref('');
async function openDetail(row) {
  detail.value = null;
  detailError.value = '';
  detailOpen.value = true;
  try {
    detail.value = await api(`/purchases/${row.id}`);
  } catch (err) {
    detailError.value = toMessage(err);
  }
}

const voidTarget = ref(null);
const doVoid = (reason) => api(`/purchases/${voidTarget.value.id}/void`, { method: 'POST', body: { reason } });
async function onVoided() {
  notify.success(t('common.voided'));
  detailOpen.value = false;
  list.load();
  emit('changed');
}

defineExpose({ openForm });
</script>

<style scoped>
.sub {
  font-size: var(--fs-xs);
  line-height: 1.4;
}
.struck {
  text-decoration: line-through;
  color: var(--c-text-muted);
}
.grid-3 {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0 var(--sp-3);
}
.items-head {
  font-size: var(--fs-sm);
  margin: var(--sp-1) 0 var(--sp-2);
}
.item-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 90px 140px 100px 36px;
  gap: var(--sp-2);
  align-items: start;
  margin-bottom: var(--sp-2);
}
.item-row .line {
  text-align: right;
  line-height: 40px;
}
.total-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  border-top: 1px solid var(--c-border);
  padding-top: var(--sp-3);
}
.big {
  font-size: var(--fs-lg);
}
.hint {
  font-size: var(--fs-xs);
  margin: var(--sp-2) 0 0;
}
.meta {
  display: grid;
  gap: var(--sp-1);
  margin-bottom: var(--sp-3);
  font-size: var(--fs-sm);
}
@media (max-width: 600px) {
  .grid-3 {
    grid-template-columns: 1fr;
  }
  .item-row {
    grid-template-columns: 1fr 1fr;
  }
  .item-row .prod {
    grid-column: span 2;
  }
  .item-row .line {
    text-align: left;
  }
}
</style>
