<template>
  <div>
    <PageHeader :title="t('nav.production')" :subtitle="t('production.subtitle')">
      <v-btn v-if="auth.can('production.manage') && tab === 'intakes'" color="primary" variant="flat" prepend-icon="mdi-plus" @click="intakes?.openForm()">{{ t('intake.new') }}</v-btn>
      <v-btn v-else-if="auth.can('production.manage')" color="primary" variant="flat" prepend-icon="mdi-plus" @click="formOpen = true">{{ t('production.new') }}</v-btn>
      <ExportButton path="/production/batches" :filters="list.filters" :name="t('nav.production')" :columns="exportCols" />
    </PageHeader>

    <v-card>
      <v-tabs v-model="tab" color="primary" density="comfortable" class="px-2">
        <v-tab value="batches">{{ t('production.tabBatches') }}</v-tab>
        <v-tab value="intakes">{{ t('intake.tab') }}</v-tab>
        <v-tab value="reconcile">{{ t('production.tabReconcile') }}</v-tab>
        <v-tab v-if="auth.can('payroll.manage')" value="wages">{{ t('production.tabWages') }}</v-tab>
      </v-tabs>
      <v-divider />

      <template v-if="tab === 'batches'">
        <div class="filter-bar">
          <DateField v-model="list.filters.date_from" :label="t('common.from')" density="compact" hide-details />
          <DateField v-model="list.filters.date_to" :label="t('common.to')" density="compact" hide-details />
          <v-select v-model="list.filters.status" :items="statusItems" :label="t('common.status')" density="compact" hide-details clearable />
        </div>
        <ErrorState v-if="list.error.value" :message="list.error.value" class="ma-4" @retry="list.load()" />
        <v-data-table-server
          v-model:page="list.page.value"
          :items-per-page="list.limit"
          :items-per-page-options="[list.limit]"
          :headers="batchHeaders"
          :items="list.rows.value"
          :items-length="list.total.value"
          :loading="list.loading.value"
          class="row-click"
          density="comfortable"
          @click:row="(_, { item }) => (openBatch = item)"
        >
          <template #item.batch_date="{ item }">
            <div>{{ shortDate(item.batch_date) }}</div>
            <div class="text-muted sub">{{ item.batch_no }}<span v-if="item.shift"> · {{ t(`shift.${item.shift}`) }}</span></div>
          </template>
          <template #item.workers="{ item }">{{ item.workers.map((w) => w.employee.nickname).join(', ') }}</template>
          <template #item.qty_washed="{ value }"><span class="num">{{ qty(value) }}</span></template>
          <template #item.wage_total="{ item }"><span class="num" :class="{ struck: item.status === 'VOID' }">{{ kip(item.wage_total) }}</span></template>
          <template #item.status="{ value }"><StatusChip :value="value" /></template>
          <template #no-data>
            <EmptyState icon="mdi-water-sync" :title="t('production.emptyTitle')" :body="t('production.emptyBody')" />
          </template>
        </v-data-table-server>
      </template>

      <TankIntakesTab v-else-if="tab === 'intakes'" ref="intakes" />

      <template v-else-if="tab === 'reconcile'">
        <div class="filter-bar">
          <DateField v-model="rec.from" :label="t('common.from')" density="compact" hide-details />
          <DateField v-model="rec.to" :label="t('common.to')" density="compact" hide-details />
        </div>
        <p class="text-muted hint">{{ t('production.reconcileHint') }}</p>
        <ErrorState v-if="rec.error" :message="rec.error" class="ma-4" @retry="loadRec()" />
        <v-data-table :headers="recHeaders" :items="rec.days" :loading="rec.loading" :items-per-page="-1" hide-default-footer density="comfortable">
          <template #item.date="{ value }">{{ shortDate(value) }}</template>
          <template #item.washed="{ value }"><span class="num">{{ qty(value) }}</span></template>
          <template #item.tanks_out="{ value }"><span class="num">{{ qty(value) }}</span></template>
          <template #item.tanks_water="{ value }"><span class="num">{{ value ? qty(value) : '' }}</span></template>
          <template #item.tanks_free="{ value }"><span class="num">{{ value ? qty(value) : '' }}</span></template>
          <template #item.diff="{ value }"><span class="num" :class="value === 0 ? 'text-success' : 'text-warning'">{{ value > 0 ? '+' : '' }}{{ qty(value) }}</span></template>
          <template v-if="rec.days.length" #tfoot>
            <tfoot>
              <tr class="foot">
                <td>{{ t('common.total') }}</td>
                <td class="num">{{ qty(rec.totals.washed) }}</td>
                <td class="num">{{ qty(rec.totals.tanks_out) }}</td>
                <td class="num">{{ rec.totals.tanks_water ? qty(rec.totals.tanks_water) : '' }}</td>
                <td />
                <td class="num">{{ rec.totals.diff > 0 ? '+' : '' }}{{ qty(rec.totals.diff) }}</td>
              </tr>
            </tfoot>
          </template>
          <template #no-data>
            <EmptyState icon="mdi-scale-balance" :title="t('production.recEmpty')" />
          </template>
        </v-data-table>
      </template>

      <template v-else>
        <div class="filter-bar">
          <MonthField v-model="wages.period" :label="t('bonus.period')" density="compact" hide-details />
        </div>
        <ErrorState v-if="wages.error" :message="wages.error" class="ma-4" @retry="loadWages()" />
        <v-data-table :headers="wageHeaders" :items="wages.rows" :loading="wages.loading" :items-per-page="-1" hide-default-footer density="comfortable">
          <template #item.share_qty_x100="{ value }"><span class="num">{{ share(value) }}</span></template>
          <template #item.wage_amount="{ value }"><span class="num">{{ kip(value) }}</span></template>
          <template #no-data>
            <EmptyState icon="mdi-account-cash-outline" :title="t('production.wagesEmpty')" />
          </template>
        </v-data-table>
      </template>
    </v-card>

    <!-- New batch -->
    <v-dialog v-model="formOpen" max-width="560" persistent>
      <v-card>
        <DialogHeader :title="t('production.new')" :subtitle="t('dlg.wash')" :icon="ICON.wash" :disabled="saving" @close="formOpen = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="formError" type="error" density="compact" class="mb-3">{{ formError }}</v-alert>
          <div class="grid-2">
            <DateField v-model="form.batch_date" :label="req(t('common.date'))" :max="today" :error-messages="check.msg('batch_date')" />
            <v-select v-model="form.shift" :items="shiftItems" :label="t('sales.shift')" clearable />
          </div>
          <span class="field-label">{{ t('production.howCounted') }}</span>
          <v-btn-toggle v-model="countMode" mandatory divided variant="outlined" color="primary" density="comfortable" class="count-toggle">
            <v-btn value="each" prepend-icon="mdi-account-outline">{{ t('production.countEach') }}</v-btn>
            <v-btn value="together" prepend-icon="mdi-account-group-outline">{{ t('production.countTogether') }}</v-btn>
          </v-btn-toggle>
          <p class="text-muted mode-hint">{{ t(countMode === 'each' ? 'production.countEachHint' : 'production.countTogetherHint') }}</p>
          <v-autocomplete
            v-model="form.worker_ids"
            :items="washers"
            item-title="nickname"
            item-value="id"
            :label="req(t('production.workers'))"
            :error-messages="check.msg('worker_ids')"
            multiple
            chips
            closable-chips
            :no-data-text="t('production.noWashers')"
            hide-details="auto"
          />
          <div v-if="countMode === 'each' && form.worker_ids.length" class="counts">
            <div v-for="id in form.worker_ids" :key="id" class="count-row">
              <span class="count-name">{{ washers.find((w) => w.id === id)?.nickname }}</span>
              <v-text-field v-model.number="counts[id]" type="number" min="1" inputmode="numeric" :label="t('production.tanksDone')" density="compact" hide-details="auto" class="count-qty" :error-messages="check.msg(`c${id}`)" />
            </div>
            <div class="count-row total">
              <span>{{ t('production.qtyWashed') }}</span>
              <span class="num">{{ qty(eachTotal) }}</span>
            </div>
            <div v-for="m in check.msg('each_total')" :key="m" class="text-error text-caption">{{ m }}</div>
          </div>
          <div class="grid-2 mt-3">
            <v-text-field v-if="countMode === 'together'" v-model.number="form.qty_washed" type="number" min="1" :label="req(t('production.qtyWashed'))" :hint="splitHint" persistent-hint :error-messages="check.msg('qty_washed')" />
            <v-text-field v-model.number="form.caps_used" type="number" min="0" :label="t('production.capsUsed')" :error-messages="check.msg('caps_used', capsMsg)" :hint="capStock ? t('production.capsOnHand', { n: qty(capStock.stock_qty) }) : ''" persistent-hint />
          </div>
          <!-- Whose tanks: the agents' tanks dropped off today come first, the rest are the plant's own (full tanks ready) -->
          <div class="plant-split mt-3">
            <v-text-field
              v-model.number="form.plant_qty"
              type="number"
              min="0"
              inputmode="numeric"
              :label="t('production.plantQty')"
              :error-messages="check.msg('plant_qty')"
              :hint="plantHint"
              persistent-hint
              @update:model-value="plantTouched = true"
            />
            <div v-if="washedNow" class="split-line text-muted">{{ t('production.splitLine', { agent: qty(Math.max(0, washedNow - (Number.isInteger(form.plant_qty) ? form.plant_qty : 0))), plant: qty(Number.isInteger(form.plant_qty) ? form.plant_qty : 0) }) }}</div>
          </div>
          <v-text-field v-model="form.note" :label="t('common.note')" class="mt-3" />
        </v-card-text>
        <v-card-actions>
          <span class="req-note">{{ t('check.requiredNote') }}</span>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="formOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(save)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Batch detail -->
    <v-dialog :model-value="!!openBatch" max-width="560" @update:model-value="!$event && (openBatch = null)">
      <v-card v-if="openBatch">
        <DialogHeader :title="openBatch.batch_no" :icon="ICON.wash" @close="openBatch = null"><StatusChip :value="openBatch.status" /></DialogHeader>
        <v-card-text>
          <dl class="kv">
            <dt>{{ t('common.date') }}</dt><dd>{{ shortDate(openBatch.batch_date) }}<span v-if="openBatch.shift"> · {{ t(`shift.${openBatch.shift}`) }}</span></dd>
            <dt>{{ t('production.qtyWashed') }}</dt><dd>{{ qty(openBatch.qty_washed) }} × {{ kip(openBatch.rate) }} = {{ kip(openBatch.wage_total) }} {{ t('common.kip') }}</dd>
            <template v-if="openBatch.plant_qty != null"><dt>{{ t('production.whose') }}</dt><dd>{{ t('production.splitLine', { agent: qty(openBatch.qty_washed - openBatch.plant_qty), plant: qty(openBatch.plant_qty) }) }}</dd></template>
            <template v-if="openBatch.caps_used"><dt>{{ t('production.capsUsed') }}</dt><dd>{{ qty(openBatch.caps_used) }}</dd></template>
            <template v-if="openBatch.note"><dt>{{ t('common.note') }}</dt><dd>{{ openBatch.note }}</dd></template>
            <template v-if="openBatch.status === 'VOID'"><dt>{{ t('void.reason') }}</dt><dd class="text-error">{{ openBatch.void_reason }}</dd></template>
          </dl>
          <v-table density="compact" class="mt-3">
            <thead><tr><th>{{ t('production.worker') }}</th><th class="num">{{ t('production.share') }}</th><th class="num">{{ t('production.wage') }}</th></tr></thead>
            <tbody>
              <tr v-for="w in openBatch.workers" :key="w.id">
                <td>{{ w.employee.nickname }}</td>
                <td class="num">{{ share(w.share_qty_x100) }}</td>
                <td class="num">{{ kip(w.wage_amount) }}</td>
              </tr>
            </tbody>
          </v-table>
        </v-card-text>
        <v-card-actions v-if="openBatch.status === 'ACTIVE' && auth.can('production.manage')">
          <v-btn color="error" variant="text" prepend-icon="mdi-cancel" @click="voidOpen = true">{{ t('production.void') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    <VoidDialog v-model="voidOpen" :title="t('production.voidTitle', { no: openBatch?.batch_no })" :action="doVoid" @done="onVoided" />
  </div>
</template>

<script setup>
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import PageHeader from '@/components/PageHeader.vue';
import ExportButton from '@/components/ExportButton.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import { addDays, kip, monthISO, qty, share, shortDate, todayISO, req } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import MonthField from '@/components/MonthField.vue';
import TankIntakesTab from '@/components/stock/TankIntakesTab.vue';

const { t } = useI18n();
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const employees = useLookup('employees');

const today = todayISO();
const tab = ref('batches');
const intakes = ref(null);
const list = useList('/production/batches', { date_from: addDays(today, -6), date_to: today, status: null });
onMounted(list.load);

const statusItems = computed(() => ['ACTIVE', 'VOID'].map((v) => ({ value: v, title: t(`status.${v}`) })));
const shiftItems = computed(() => ['MORNING', 'EVENING', 'EXTRA'].map((v) => ({ value: v, title: t(`shift.${v}`) })));
const washers = computed(() => employees.items.value.filter((e) => e.is_washer));
const exportCols = computed(() => [
  { title: t('common.date'), value: (r) => shortDate(r.batch_date) },
  { title: 'No.', value: (r) => r.batch_no },
  { title: t('production.workers'), value: (r) => (r.workers || []).map((w) => w.employee?.nickname).join(', ') },
  { title: t('production.qtyWashed'), value: (r) => r.qty_washed },
  { title: t('production.wageTotal'), value: (r) => r.wage_total },
  { title: t('common.status'), value: (r) => t(`status.${r.status}`) },
]);
const batchHeaders = computed(() => [
  { title: t('common.date'), key: 'batch_date', sortable: false },
  { title: t('production.workers'), key: 'workers', sortable: false },
  { title: t('production.qtyWashed'), key: 'qty_washed', align: 'end', sortable: false },
  { title: t('production.wageTotal'), key: 'wage_total', align: 'end', sortable: false },
  { title: t('common.status'), key: 'status', sortable: false },
]);

// Reconcile
const rec = reactive({ from: addDays(today, -6), to: today, days: [], totals: {}, loading: false, error: '' });
const recHeaders = computed(() => [
  { title: t('common.date'), key: 'date', sortable: false },
  { title: t('production.washed'), key: 'washed', align: 'end', sortable: false },
  { title: t('production.tanksOut'), key: 'tanks_out', align: 'end', sortable: false },
  { title: t('production.tanksWater'), key: 'tanks_water', align: 'end', sortable: false },
  { title: t('production.tanksFree'), key: 'tanks_free', align: 'end', sortable: false },
  { title: t('production.diff'), key: 'diff', align: 'end', sortable: false },
]);
async function loadRec() {
  if (!rec.from || !rec.to) return;
  rec.loading = true;
  rec.error = '';
  try {
    const res = await api(`/production/reconcile?date_from=${rec.from}&date_to=${rec.to}`);
    rec.days = res.days;
    rec.totals = res.totals;
  } catch (err) {
    rec.days = [];
    rec.error = toMessage(err);
  } finally {
    rec.loading = false;
  }
}

// Wages per month
const wages = reactive({ period: monthISO(), rows: [], loading: false, error: '' });
const wageHeaders = computed(() => [
  { title: t('production.worker'), key: 'nickname', sortable: false },
  { title: t('production.batches'), key: 'batches', align: 'end', sortable: false },
  { title: t('production.share'), key: 'share_qty_x100', align: 'end', sortable: false },
  { title: t('production.wage'), key: 'wage_amount', align: 'end', sortable: false },
]);
async function loadWages() {
  if (!wages.period) return;
  wages.loading = true;
  wages.error = '';
  try {
    wages.rows = (await api(`/production/wages?period=${wages.period}`)).workers;
  } catch (err) {
    wages.rows = [];
    wages.error = toMessage(err);
  } finally {
    wages.loading = false;
  }
}

watch(tab, (v) => {
  if (v === 'reconcile') loadRec();
  if (v === 'wages') loadWages();
});
watch(() => [rec.from, rec.to], loadRec);
watch(() => wages.period, loadWages);

// New batch
const formOpen = ref(false);
const saving = ref(false);
const formError = ref('');
const form = reactive({ worker_ids: [] });
// Wash pay is counted per person (each paid for their own tanks) or, when a team worked together,
// as one total split equally
const countMode = ref('each');
const counts = reactive({});
watch(formOpen, (open) => {
  if (!open) return;
  Object.assign(form, { batch_date: today, shift: null, qty_washed: null, caps_used: 0, plant_qty: null, worker_ids: [], note: '' });
  plantTouched.value = false;
  for (const k of Object.keys(counts)) delete counts[k];
  countMode.value = 'each';
  formError.value = '';
  check.reset();
});
const okQty = (n) => Number.isInteger(n) && n > 0;
const eachTotal = computed(() => form.worker_ids.reduce((s, id) => s + (okQty(counts[id]) ? counts[id] : 0), 0));
const splitHint = computed(() => (form.worker_ids.length > 1 && okQty(form.qty_washed)
  ? t('production.splitHint', { n: form.worker_ids.length, each: share(Math.floor((form.qty_washed * 100) / form.worker_ids.length)) })
  : ''));
// Plant tanks in this wash: washed minus the agents' tanks dropped off that day and not washed yet (same rule as
// the API). Filled in until the user types a number of their own.
const washedNow = computed(() => (countMode.value === 'each' ? eachTotal.value : (okQty(form.qty_washed) ? form.qty_washed : 0)));
const agentPending = ref(0);
const plantTouched = ref(false);
async function loadPending() {
  agentPending.value = 0;
  if (!formOpen.value || !form.batch_date) return;
  try {
    agentPending.value = (await api(`/tank-stock?date=${form.batch_date}`)).wash.pending;
  } catch {
    agentPending.value = 0; // the API works the split out itself when the number is not sent
  }
}
watch(() => [formOpen.value, form.batch_date], loadPending);
watch([washedNow, agentPending], () => {
  if (!plantTouched.value) form.plant_qty = washedNow.value ? Math.max(0, washedNow.value - agentPending.value) : null;
});
const plantHint = computed(() => (agentPending.value ? t('production.plantHint', { n: qty(agentPending.value) }) : t('production.plantHintNone')));

// Caps come out of the first tracked CAP product (same rule as the API); only shown to roles that see stock
const capStock = ref(null);
async function loadCaps() {
  capStock.value = null;
  if (!auth.can('stock.view')) return;
  try {
    const caps = (await api('/stock')).data.filter((p) => p.kind === 'CAP');
    capStock.value = caps.sort((a, b) => a.id - b.id)[0] || null;
  } catch {
    capStock.value = null; // the API still refuses a batch that uses more caps than there are
  }
}
watch(formOpen, (open) => { if (open) loadCaps(); });
const capsMsg = computed(() => (capStock.value && Number.isInteger(form.caps_used) && form.caps_used > capStock.value.stock_qty
  ? t('errors.INSUFFICIENT_STOCK', { stock: `${qty(capStock.value.stock_qty)} ${capStock.value.unit}` }) : ''));
// Same ceiling as the API: one wash record holds at most 100,000 tanks (and caps)
const MAX_WASHED = 100000;
const check = useFormCheck(() => {
  const out = {
    batch_date: need(form.batch_date),
    worker_ids: !form.worker_ids.length && 'pickWorker',
    caps_used: wholeNumber(form.caps_used, { min: 0, max: MAX_WASHED, required: false }),
    caps: capsMsg.value && { text: capsMsg.value },
    plant_qty: wholeNumber(form.plant_qty, { min: 0, max: MAX_WASHED, required: false })
      || (Number.isInteger(form.plant_qty) && form.plant_qty > washedNow.value && { key: 'plantOver', params: { n: qty(washedNow.value) } }),
  };
  if (countMode.value === 'each') {
    form.worker_ids.forEach((id) => { out[`c${id}`] = wholeNumber(counts[id], { max: MAX_WASHED }); });
    out.each_total = eachTotal.value > MAX_WASHED && { key: 'totalMax', params: { n: MAX_WASHED.toLocaleString('en-US') } };
  } else out.qty_washed = wholeNumber(form.qty_washed, { max: MAX_WASHED });
  return out;
});

async function save() {
  saving.value = true;
  formError.value = '';
  try {
    const batch = await api('/production/batches', {
      method: 'POST',
      body: {
        batch_date: form.batch_date,
        shift: form.shift,
        caps_used: Number.isInteger(form.caps_used) ? form.caps_used : 0,
        ...(Number.isInteger(form.plant_qty) && { plant_qty: form.plant_qty }),
        note: form.note,
        ...(countMode.value === 'each'
          ? { workers: form.worker_ids.map((id) => ({ employee_id: id, qty: counts[id] })) }
          : { worker_ids: form.worker_ids, qty_washed: form.qty_washed }),
      },
    });
    formOpen.value = false;
    notify.success(t('production.saved', { no: batch.batch_no, wage: kip(batch.wage_total) }));
    list.load();
    openBatch.value = batch;
  } catch (err) {
    formError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}

// Detail and void
const openBatch = ref(null);
const voidOpen = ref(false);
const doVoid = (reason) => api(`/production/batches/${openBatch.value.id}/void`, { method: 'POST', body: { reason } });
function onVoided(updated) {
  openBatch.value = updated;
  notify.success(t('production.voided'));
  list.load();
}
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
.hint {
  font-size: var(--fs-xs);
  padding: var(--sp-2) var(--sp-4) 0;
  margin: 0;
}
.foot td {
  font-weight: 600;
  border-top: 1px solid var(--c-border);
}
.count-toggle {
  width: 100%;
}
.count-toggle .v-btn {
  flex: 1 1 0;
}
.mode-hint {
  font-size: var(--fs-xs);
  margin: var(--sp-2) 0 var(--sp-3);
}
.counts {
  margin-top: var(--sp-3);
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
  padding: var(--sp-2) var(--sp-3);
}
.count-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  padding: var(--sp-1) 0;
}
.count-name {
  min-width: 0;
  overflow-wrap: anywhere;
}
.count-qty {
  flex: 0 0 140px;
}
.split-line {
  font-size: var(--fs-xs);
  margin-top: var(--sp-1);
}
.count-row.total {
  border-top: 1px solid var(--c-border);
  margin-top: var(--sp-1);
  padding-top: var(--sp-2);
  font-weight: 600;
  color: var(--c-navy);
}
</style>
