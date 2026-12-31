<template>
  <div>
    <PageHeader :title="t('nav.stock')" :subtitle="t('stock.subtitle')">
      <v-btn v-if="canBuy" color="primary" variant="flat" prepend-icon="mdi-plus" @click="purchases?.openForm()">{{ t('purchases.new') }}</v-btn>
      <ExportButton v-if="tab !== 'purchases'" :path="tab === 'onhand' ? '/stock' : '/stock/movements'" :filters="tab === 'onhand' ? {} : moves.filters" :name="tab === 'onhand' ? t('nav.stock') : t('stock.tabMovements')" :columns="tab === 'onhand' ? onHandCols : moveCols" />
    </PageHeader>

    <v-card>
      <AppTabs v-model="tab" :label="t('nav.stock')" :items="[{ value: 'onhand', title: t('stock.tabOnHand') }, { value: 'movements', title: t('stock.tabMovements') }, { value: 'purchases', title: t('stock.tabPurchases'), show: canBuy }]" />
      <v-divider />

      <!-- On hand -->
      <template v-if="tab === 'onhand'">
        <FullTanksCard ref="fullTanks" />
        <ErrorState v-if="overview.error" :message="overview.error" class="ma-4" @retry="loadOverview()" />
        <v-alert v-else-if="overview.low_count" type="warning" variant="tonal" density="compact" class="ma-4">{{ t('stock.lowAlert', { n: overview.low_count }) }}</v-alert>
        <v-data-table
          :headers="onHandHeaders"
          class="compact-cards headline-cards"
          v-mobile-more="[t('ux.more'), t('common.showLess')]"
          :items="overview.rows"
          :loading="overview.loading"
          :items-per-page="-1"
          hide-default-footer
          density="comfortable"
        >
          <template #item.name="{ item }">
            <div>{{ item.kind === 'TANK' ? t('stock.tankTitle') : item.name }}</div>
            <!-- the product is named as an empty tank, but the TANK row counts every plant tank, not only the empties waiting at the plant shown in the card above -->
            <div class="text-muted sub">{{ item.code }}<template v-if="item.kind === 'TANK'"> · {{ item.name }}</template> · {{ item.kind === 'TANK' ? t('stock.tankAll') : t(`settings.kinds.${item.kind}`) }}</div>
          </template>
          <template #item.stock_qty="{ item }">
            <span class="nobr"><span class="num strong" :class="{ 'text-error': item.low }">{{ qty(item.stock_qty) }}</span><span class="text-muted sub unit-gap">{{ item.unit }}</span></span>
            <!-- the low-stock mark rides along with the quantity, so the minimum sits right beside it -->
            <v-chip v-if="item.low" color="warning" size="small" variant="tonal" label class="ml-2">{{ t('stock.low') }}</v-chip>
          </template>
          <template #item.min_stock="{ item }"><span class="num text-muted">{{ item.min_stock ? qty(item.min_stock) : '' }}</span></template>
          <template #item.actions="{ item }">
            <span class="row-acts">
              <RowAction :icon="ICON.history" :tip="t('stock.history')" labelled @click="showMoves(item)" />
              <RowAction v-if="canAdjust" :icon="ICON.count" :tip="t('stock.adjust')" labelled @click="openAdjust(item)" />
            </span>
          </template>
          <template #no-data>
            <EmptyState icon="mdi-package-variant-closed" :title="t('stock.emptyTitle')" :body="t('stock.emptyBody')" />
          </template>
        </v-data-table>
      </template>

      <!-- Movements -->
      <template v-if="tab === 'movements'">
        <div class="filter-bar">
          <v-select v-model="moves.filters.product_id" :items="overview.rows" item-title="name" item-value="id" :label="t('sales.product')" density="compact" hide-details clearable class="grow" />
          <v-select v-model="moves.filters.type" :items="typeItems" :label="t('stock.type')" density="compact" hide-details clearable />
          <DateField v-model="moves.filters.date_from" :label="t('common.from')" density="compact" hide-details />
          <DateField v-model="moves.filters.date_to" :label="t('common.to')" density="compact" hide-details />
        </div>
        <ErrorState v-if="moves.error.value" :message="moves.error.value" class="ma-4" @retry="moves.load()" />
        <div v-if="listSum" class="summary-strip" aria-live="polite">
          <span>{{ t('ux.countItems') }}<b>{{ listSum.count.toLocaleString('en-US') }}</b></span>
          <template v-if="moves.filters.product_id">
            <span>{{ t('ux.qtyIn') }}<b class="text-success">+{{ qty(listSum.in) }}</b></span>
            <span>{{ t('ux.qtyOut') }}<b class="text-error">−{{ qty(listSum.out) }}</b></span>
          </template>
          <span v-else class="text-muted">{{ t('ux.pickProduct') }}</span>
        </div>
        <v-data-table-server
          v-model:page="moves.page.value"
          :items-per-page="moves.limit"
          :items-per-page-options="[moves.limit]"
          :headers="moveHeaders"
          :items="moves.rows.value"
          :items-length="moves.total.value"
          :loading="moves.loading.value"
          density="comfortable"
        >
          <template #item.moved_at="{ value }">{{ shortDate(value) }}</template>
          <template #item.product="{ item }">{{ item.product.name }}</template>
          <template #item.type="{ value }">{{ t(`stock.types.${value}`) }}</template>
          <template #item.qty="{ item }">
            <span class="nobr"><span class="num strong" :class="item.qty < 0 ? 'text-error' : 'text-success'">{{ item.qty > 0 ? '+' : '' }}{{ qty(item.qty) }}</span><span class="text-muted sub unit-gap">{{ item.product.unit }}</span></span>
          </template>
          <template #no-data>
            <EmptyState icon="mdi-swap-vertical" :title="t('stock.noMoves')" />
          </template>
        </v-data-table-server>
      </template>

      <PurchasesTab v-if="canBuy" v-show="tab === 'purchases'" ref="purchases" @changed="loadOverview" />
    </v-card>

    <!-- Count / damage / opening -->
    <v-dialog :fullscreen="xs" v-model="adjustOpen" max-width="480" persistent>
      <v-card v-if="adjustItem">
        <DialogHeader :title="`${t('stock.adjust')} · ${adjustItem.name}`" :icon="ICON.adjust" :disabled="adjusting" @close="adjustOpen = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="adjustError" type="error" density="compact" class="mb-3">{{ adjustError }}</v-alert>
          <v-btn-toggle v-model="adj.mode" mandatory color="primary" variant="outlined" density="comfortable" class="mb-4 mode-toggle">
            <v-btn value="COUNT">{{ t('stock.modes.COUNT') }}</v-btn>
            <v-btn value="DAMAGE">{{ t('stock.modes.DAMAGE') }}</v-btn>
            <v-btn value="OPENING">{{ t('stock.modes.OPENING') }}</v-btn>
          </v-btn-toggle>
          <p class="text-muted hint">{{ t(`stock.modeHint.${adj.mode}`) }}</p>
          <div class="grid-2">
            <v-text-field v-model="adj.qty" type="number" min="0" :label="`${t(`stock.qtyLabel.${adj.mode}`)} *`" :suffix="adjustItem.unit" :error-messages="check.msg('qty', stockMsg)" autofocus />
            <DateField v-model="adj.date" warn-old :label="`${t('common.date')} *`" :max="today" :error-messages="check.msg('date')" />
          </div>
          <v-text-field v-model="adj.note" :label="adj.mode === 'DAMAGE' ? `${t('stock.reason')} *` : t('common.note')" :error-messages="check.msg('note')" />
          <p v-if="preview" class="preview">{{ preview }}</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="adjusting" @click="adjustOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="adjusting" @click="check.submit(saveAdjust)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { useDisplay } from 'vuetify';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useListSum } from '@/composables/useListSum';
import { useApiError } from '@/composables/useApiError';
import PageHeader from '@/components/PageHeader.vue';
import AppTabs from '@/components/AppTabs.vue';
import { useRoute } from 'vue-router';
import EmptyState from '@/components/EmptyState.vue';
import PurchasesTab from '@/components/stock/PurchasesTab.vue';
import FullTanksCard from '@/components/stock/FullTanksCard.vue';
import { addDays, qty, shortDate, todayISO } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import RowAction from '@/components/RowAction.vue';
import ExportButton from '@/components/ExportButton.vue';
import { mobileKeep } from '@/utils/mobileCards';

const { t } = useI18n();
const { xs } = useDisplay(); // data-entry dialogs fill a phone screen, like the sale and wash forms
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const today = todayISO();

const canAdjust = computed(() => auth.can('stock.manage'));
const canBuy = computed(() => auth.can('purchases.manage'));
// ?tab= opens a tab (links from expenses)
const tab = ref(['onhand', 'movements', 'purchases'].includes(useRoute().query.tab) ? useRoute().query.tab : 'onhand');
const purchases = ref(null);
const fullTanks = ref(null); // empties at the plant change with the TANK20 count

const overview = reactive({ rows: [], low_count: 0, loading: false, error: '' });
async function loadOverview() {
  overview.loading = true;
  overview.error = '';
  try {
    const res = await api('/stock');
    overview.rows = res.data;
    overview.low_count = res.low_count;
  } catch (err) {
    overview.error = toMessage(err);
  } finally {
    overview.loading = false;
  }
}

const moves = useList('/stock/movements', { product_id: null, type: null, date_from: addDays(todayISO(), -6), date_to: todayISO() });

// Strip above the movements: count always; in / out only for one product (units differ between products)
const listSum = useListSum(moves, '/stock/movements', (rows) => ({
  count: rows.length,
  in: rows.filter((r) => r.qty > 0).reduce((a, r) => a + Number(r.qty), 0),
  out: rows.filter((r) => r.qty < 0).reduce((a, r) => a - Number(r.qty), 0),
}));
onMounted(() => {
  loadOverview();
  moves.load();
});

function showMoves(item) {
  moves.filters.product_id = item.id;
  tab.value = 'movements';
}

const TYPES = ['OPENING', 'PURCHASE', 'SALE', 'PRODUCE_USE', 'ADJUST', 'DAMAGE', 'VOID'];
const typeItems = computed(() => TYPES.map((v) => ({ value: v, title: t(`stock.types.${v}`) })));
const onHandHeaders = computed(() => mobileKeep([
  { title: t('sales.product'), key: 'name', sortable: false },
  { title: t('stock.onHand'), key: 'stock_qty', align: 'end', sortable: false },
  { title: t('settings.minStock'), key: 'min_stock', align: 'end', sortable: false },
  { title: '', key: 'actions', align: 'end', sortable: false },
], ['name', 'stock_qty'], { amount: 'stock_qty' }));
const moveHeaders = computed(() => [
  // moved_at is when the entry was saved, not the document's date (a wash saved late shows today)
  { title: t('ux.recordedAt'), key: 'moved_at', sortable: false },
  { title: t('sales.product'), key: 'product', sortable: false },
  { title: t('stock.type'), key: 'type', sortable: false },
  { title: t('sales.qty'), key: 'qty', align: 'end', sortable: false },
  { title: t('common.note'), key: 'note', sortable: false },
]);

const onHandCols = computed(() => [
  { title: t('master.code'), value: (r) => r.code },
  { title: t('sales.product'), value: (r) => r.name },
  { title: t('stock.onHand'), value: (r) => Number(r.stock_qty) },
  { title: t('settings.minStock'), value: (r) => Number(r.min_stock || 0) },
  { title: t('stock.low'), value: (r) => (r.low ? t('stock.low') : '') },
]);
const moveCols = computed(() => [
  { title: t('ux.recordedAt'), value: (r) => shortDate(r.moved_at) },
  { title: t('sales.product'), value: (r) => r.product?.name },
  { title: t('stock.type'), value: (r) => t(`stock.types.${r.type}`) },
  { title: t('sales.qty'), value: (r) => Number(r.qty) },
  { title: t('common.note'), value: (r) => r.note || '' },
]);

const adjustOpen = ref(false);
const adjustItem = ref(null);
const adjusting = ref(false);
const adjustError = ref('');
const adj = reactive({ mode: 'COUNT', qty: '', date: today, note: '' });

function openAdjust(item) {
  adjustItem.value = item;
  adjustError.value = '';
  Object.assign(adj, { mode: 'COUNT', qty: '', date: today, note: '' });
  check.reset();
  adjustOpen.value = true;
}

const qtyNum = computed(() => (/^\d+$/.test(String(adj.qty).trim()) ? Number(adj.qty) : null));
const preview = computed(() => {
  if (qtyNum.value === null || !adjustItem.value) return '';
  const now = adjustItem.value.stock_qty;
  const next = adj.mode === 'COUNT' ? qtyNum.value : adj.mode === 'DAMAGE' ? now - qtyNum.value : now + qtyNum.value;
  return t('stock.preview', { from: qty(now), to: qty(next), diff: `${next - now > 0 ? '+' : ''}${qty(next - now)}` });
});
// Damage takes stock out: no more than is on hand
const stockMsg = computed(() => (adj.mode === 'DAMAGE' && adjustItem.value && qtyNum.value > adjustItem.value.stock_qty
  ? t('errors.INSUFFICIENT_STOCK', { stock: `${qty(adjustItem.value.stock_qty)} ${adjustItem.value.unit}` }) : ''));
const check = useFormCheck(() => ({
  qty: wholeNumber(adj.qty, { min: adj.mode === 'COUNT' ? 0 : 1 }),
  date: need(adj.date),
  note: adj.mode === 'DAMAGE' && need(adj.note),
  stock: stockMsg.value && { text: stockMsg.value },
}));

async function saveAdjust() {
  adjusting.value = true;
  adjustError.value = '';
  try {
    const res = await api('/stock/adjustments', { method: 'POST', body: { mode: adj.mode, product_id: adjustItem.value.id, qty: qtyNum.value, date: adj.date, note: adj.note.trim() || undefined } });
    adjustOpen.value = false;
    notify.success(res.delta === 0 ? t('stock.countMatches') : t('common.saved'));
    loadOverview();
    moves.load();
    fullTanks.value?.load();
  } catch (err) {
    adjustError.value = toMessage(err);
  } finally {
    adjusting.value = false;
  }
}
</script>

<style scoped>
.sub {
  font-size: var(--fs-xs);
  line-height: 1.4;
}
.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 var(--sp-3);
}
.hint {
  font-size: var(--fs-sm);
  margin: 0 0 var(--sp-3);
}
.preview {
  font-size: var(--fs-sm);
  font-weight: 600;
  margin: 0;
}
.mode-toggle {
  width: 100%;
}
.mode-toggle .v-btn {
  flex: 1;
}
@media (max-width: 600px) {
  .grid-2 {
    grid-template-columns: 1fr;
  }
}
</style>
