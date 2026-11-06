<template>
  <div>
    <PageHeader :title="t('nav.production')" :subtitle="t('production.subtitle')">
      <v-btn v-if="auth.can('production.manage')" color="primary" variant="flat" prepend-icon="mdi-plus" @click="formOpen = true">{{ t('production.new') }}</v-btn>
    </PageHeader>

    <v-card>
      <v-tabs v-model="tab" color="primary" density="comfortable" class="px-2">
        <v-tab value="batches">{{ t('production.tabBatches') }}</v-tab>
        <v-tab value="reconcile">{{ t('production.tabReconcile') }}</v-tab>
        <v-tab v-if="auth.can('payroll.manage')" value="wages">{{ t('production.tabWages') }}</v-tab>
      </v-tabs>
      <v-divider />

      <template v-if="tab === 'batches'">
        <div class="filter-bar">
          <v-text-field v-model="list.filters.date_from" type="date" :label="t('common.from')" density="compact" hide-details />
          <v-text-field v-model="list.filters.date_to" type="date" :label="t('common.to')" density="compact" hide-details />
          <v-select v-model="list.filters.status" :items="statusItems" :label="t('common.status')" density="compact" hide-details clearable />
        </div>
        <v-alert v-if="list.error.value" type="error" density="compact" class="ma-4">{{ list.error.value }}</v-alert>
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

      <template v-else-if="tab === 'reconcile'">
        <div class="filter-bar">
          <v-text-field v-model="rec.from" type="date" :label="t('common.from')" density="compact" hide-details />
          <v-text-field v-model="rec.to" type="date" :label="t('common.to')" density="compact" hide-details />
        </div>
        <p class="text-muted hint">{{ t('production.reconcileHint') }}</p>
        <v-alert v-if="rec.error" type="error" density="compact" class="ma-4">{{ rec.error }}</v-alert>
        <v-data-table :headers="recHeaders" :items="rec.days" :loading="rec.loading" :items-per-page="-1" hide-default-footer density="comfortable">
          <template #item.date="{ value }">{{ shortDate(value) }}</template>
          <template #item.washed="{ value }"><span class="num">{{ qty(value) }}</span></template>
          <template #item.tanks_out="{ value }"><span class="num">{{ qty(value) }}</span></template>
          <template #item.tanks_free="{ value }"><span class="num">{{ value ? qty(value) : '' }}</span></template>
          <template #item.diff="{ value }"><span class="num" :class="value === 0 ? 'text-success' : 'text-warning'">{{ value > 0 ? '+' : '' }}{{ qty(value) }}</span></template>
          <template v-if="rec.days.length" #tfoot>
            <tfoot>
              <tr class="foot">
                <td>{{ t('common.total') }}</td>
                <td class="num">{{ qty(rec.totals.washed) }}</td>
                <td class="num">{{ qty(rec.totals.tanks_out) }}</td>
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
          <v-text-field v-model="wages.period" type="month" :label="t('bonus.period')" density="compact" hide-details />
        </div>
        <v-alert v-if="wages.error" type="error" density="compact" class="ma-4">{{ wages.error }}</v-alert>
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
        <v-card-title class="dlg-title">{{ t('production.new') }}</v-card-title>
        <v-card-text class="pt-4">
          <v-alert v-if="formError" type="error" density="compact" class="mb-3">{{ formError }}</v-alert>
          <div class="grid-2">
            <v-text-field v-model="form.batch_date" type="date" :label="t('common.date')" :max="today" />
            <v-select v-model="form.shift" :items="shiftItems" :label="t('sales.shift')" clearable />
            <v-text-field v-model.number="form.qty_washed" type="number" min="1" :label="t('production.qtyWashed')" autofocus />
            <v-text-field v-model.number="form.caps_used" type="number" min="0" :label="t('production.capsUsed')" />
          </div>
          <v-autocomplete
            v-model="form.worker_ids"
            :items="washers"
            item-title="nickname"
            item-value="id"
            :label="t('production.workers')"
            multiple
            chips
            closable-chips
            :hint="t('production.workersHint')"
            persistent-hint
            :no-data-text="t('production.noWashers')"
          />
          <v-text-field v-model="form.note" :label="t('common.note')" class="mt-3" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="formOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" :disabled="!canSave" @click="save">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Batch detail -->
    <v-dialog :model-value="!!openBatch" max-width="560" @update:model-value="!$event && (openBatch = null)">
      <v-card v-if="openBatch">
        <v-card-title class="dlg-title d-flex align-center">
          {{ openBatch.batch_no }} <StatusChip :value="openBatch.status" class="ml-3" />
          <v-spacer />
          <v-btn icon="mdi-close" variant="text" size="small" :aria-label="t('common.close')" @click="openBatch = null" />
        </v-card-title>
        <v-card-text>
          <dl class="kv">
            <dt>{{ t('common.date') }}</dt><dd>{{ shortDate(openBatch.batch_date) }}<span v-if="openBatch.shift"> · {{ t(`shift.${openBatch.shift}`) }}</span></dd>
            <dt>{{ t('production.qtyWashed') }}</dt><dd>{{ qty(openBatch.qty_washed) }} × {{ kip(openBatch.rate) }} = {{ kip(openBatch.wage_total) }} {{ t('common.kip') }}</dd>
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
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import { addDays, kip, monthISO, qty, share, shortDate, todayISO } from '@/utils/format';

const { t } = useI18n();
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const employees = useLookup('employees');

const today = todayISO();
const tab = ref('batches');
const list = useList('/production/batches', { date_from: addDays(today, -6), date_to: today, status: null });
onMounted(list.load);

const statusItems = computed(() => ['ACTIVE', 'VOID'].map((v) => ({ value: v, title: t(`status.${v}`) })));
const shiftItems = computed(() => ['MORNING', 'EVENING', 'EXTRA'].map((v) => ({ value: v, title: t(`shift.${v}`) })));
const washers = computed(() => employees.items.value.filter((e) => e.is_washer));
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
const form = reactive({});
watch(formOpen, (open) => {
  if (!open) return;
  Object.assign(form, { batch_date: today, shift: null, qty_washed: null, caps_used: 0, worker_ids: [], note: '' });
  formError.value = '';
});
const canSave = computed(() => form.batch_date && Number.isInteger(form.qty_washed) && form.qty_washed > 0 && form.worker_ids?.length > 0);

async function save() {
  saving.value = true;
  formError.value = '';
  try {
    const batch = await api('/production/batches', {
      method: 'POST',
      body: { ...form, caps_used: Number.isInteger(form.caps_used) ? form.caps_used : 0 },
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
.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 var(--sp-3);
}
.foot td {
  font-weight: 600;
  border-top: 1px solid var(--c-border);
}
</style>
