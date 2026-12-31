<template>
  <div>
    <PageHeader :title="t('nav.production')" :subtitle="t('production.subtitle')">
      <v-btn v-if="auth.can('production.manage') && tab === 'intakes'" color="primary" variant="flat" prepend-icon="mdi-plus" @click="intakes?.openForm()">{{ t('intake.new') }}</v-btn>
      <v-btn v-else-if="auth.can('production.manage')" color="primary" variant="flat" prepend-icon="mdi-plus" @click="formOpen = true">{{ t('production.new') }}</v-btn>
      <ExportButton path="/production/batches" :filters="list.filters" :name="t('nav.production')" :columns="exportCols" />
    </PageHeader>

    <v-card>
      <AppTabs v-model="tab" :items="tabItems" :label="t('nav.production')" />
      <v-divider />

      <template v-if="tab === 'batches'">
        <div class="filter-bar">
          <DateField v-model="list.filters.date_from" :label="t('common.from')" density="compact" hide-details />
          <DateField v-model="list.filters.date_to" :label="t('common.to')" density="compact" hide-details />
          <v-select v-model="list.filters.status" :items="statusItems" :label="t('common.status')" density="compact" hide-details clearable />
        </div>
        <ErrorState v-if="list.error.value" :message="list.error.value" class="ma-4" @retry="list.load()" />
        <div v-if="listSum" class="summary-strip" aria-live="polite">
          <span>{{ t('ux.countItems') }}<b>{{ listSum.count.toLocaleString('en-US') }}</b></span>
          <span>{{ t('production.qtyWashed') }}<b>{{ qty(listSum.washed) }}</b></span>
          <span>{{ t('production.wageTotal') }}<b>{{ kip(listSum.wage) }}</b></span>
          <span v-if="listSum.voided" class="text-muted">{{ t('ux.voidedItems', { n: listSum.voided }) }}</span>
        </div>
        <v-data-table-server
          v-model:page="list.page.value"
          :items-per-page="list.limit"
          :items-per-page-options="[list.limit]"
          :headers="batchHeaders"
          :items="list.rows.value"
          :items-length="list.total.value"
          :loading="list.loading.value"
          class="row-click row-open compact-cards headline-cards"
          density="comfortable"
          v-key-rows
          @click:row="(_, { item }) => (openBatch = item)"
        >
          <template #item.batch_date="{ item }">
            <div>{{ shortDate(item.batch_date) }}</div>
            <div class="text-muted sub">{{ item.batch_no }}<span v-if="item.shift"> · {{ t(`shift.${item.shift}`) }}</span></div>
          </template>
          <template #item.workers="{ item }">{{ item.workers.map((w) => w.employee.nickname).join(', ') }}</template>
          <template #item.qty_washed="{ value }"><span class="num">{{ qty(value) }}</span><span class="text-muted d-sm-none unit-gap">{{ t('common.tanks') }}</span></template>
          <!-- Only a void batch has a status worth showing: beside the struck-out wage, no column of its own -->
          <template #item.wage_total="{ item }"><StatusChip v-if="item.status === 'VOID'" value="VOID" class="mr-2" /><span class="num" :class="{ struck: item.status === 'VOID' }">{{ kip(item.wage_total) }}</span></template>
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
        <!-- phones: the totals as a strip (a multi-column footer squeezed the day cards to one column's width) -->
        <div v-if="xs && rec.days.length" class="summary-strip">
          <span>{{ t('production.washed') }} <b>{{ qty(rec.totals.washed || 0) }}</b></span>
          <span>{{ t('production.tanksOut') }} <b>{{ qty(rec.totals.tanks_out || 0) }}</b></span>
          <span>{{ t('production.diff') }} <b :class="diffTone(rec.totals.diff)">{{ rec.totals.diff > 0 ? '+' : '' }}{{ qty(rec.totals.diff) }}</b></span>
        </div>
        <ErrorState v-if="rec.error" :message="rec.error" class="ma-4" @retry="loadRec()" />
        <v-data-table :headers="recHeaders" class="figure-cards" v-mobile-more="[t('ux.more'), t('common.showLess')]" :items="rec.days" :loading="rec.loading" :items-per-page="-1" hide-default-footer density="comfortable">
          <template #item.date="{ value }">{{ shortDate(value) }}</template>
          <template #item.washed="{ value }"><span class="num">{{ value ? qty(value) : '' }}</span></template>
          <template #item.tanks_out="{ value }"><span class="num">{{ value ? qty(value) : '' }}</span></template>
          <template #item.tanks_water="{ value }"><span class="num">{{ value ? qty(value) : '' }}</span></template>
          <template #item.tanks_free="{ value }"><span class="num">{{ value ? qty(value) : '' }}</span></template>
          <template #item.diff="{ value }"><span class="num" :class="diffTone(value)">{{ value > 0 ? '+' : '' }}{{ qty(value) }}</span></template>
          <template v-if="rec.days.length && !xs" #tfoot>
            <tfoot>
              <tr class="foot">
                <td>{{ t('common.total') }}</td>
                <td class="num">{{ rec.totals.washed ? qty(rec.totals.washed) : '' }}</td>
                <td class="num">{{ rec.totals.tanks_out ? qty(rec.totals.tanks_out) : '' }}</td>
                <td class="num">{{ rec.totals.tanks_water ? qty(rec.totals.tanks_water) : '' }}</td>
                <td v-if="recFree" class="num">{{ qty(recFree) }}</td>
                <td class="num" :class="diffTone(rec.totals.diff)">{{ rec.totals.diff > 0 ? '+' : '' }}{{ qty(rec.totals.diff) }}</td>
              </tr>
            </tfoot>
          </template>
          <template #no-data>
            <EmptyState icon="mdi-scale-balance" :title="t('production.recEmpty')" />
          </template>
        </v-data-table>
      </template>

    </v-card>

    <!-- New batch -->
    <v-dialog v-model="formOpen" max-width="560" persistent :fullscreen="xs" scrollable>
      <v-card>
        <DialogHeader :title="t('production.new')" :subtitle="t('dlg.wash')" :icon="ICON.wash" :disabled="saving" @close="formOpen = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="formError" type="error" density="compact" class="mb-3">{{ formError }}</v-alert>
          <div class="form-section">{{ t('ux.washWhen') }}</div>
          <div class="grid-2">
            <DateField v-model="form.batch_date" warn-old :label="req(t('common.date'))" :max="today" :error-messages="check.msg('batch_date')" />
            <v-select v-model="form.shift" :items="shiftItems" :label="t('sales.shift')" clearable />
          </div>
          <span class="field-label">{{ t('production.howCounted') }}</span>
          <v-btn-toggle v-model="countMode" mandatory divided variant="outlined" color="primary" density="comfortable" class="count-toggle">
            <v-btn value="each" prepend-icon="mdi-account-outline">{{ t('production.countEach') }}</v-btn>
            <v-btn value="together" prepend-icon="mdi-account-group-outline">{{ t('production.countTogether') }}</v-btn>
          </v-btn-toggle>
          <p class="text-muted mode-hint">{{ t(countMode === 'each' ? 'production.countEachHint' : 'production.countTogetherHint') }}</p>
          <!-- washers are tapped on and off right here: a dropdown had to be closed by hand before the tank rows showed -->
          <v-input :error-messages="check.msg('worker_ids')" hide-details="auto" class="washer-input">
            <div class="washer-pick">
              <span class="field-label">{{ req(t('production.workers')) }}</span>
              <v-chip-group v-if="washers.length" v-model="form.worker_ids" multiple column selected-class="washer-on">
                <v-chip v-for="w in washers" :key="w.id" :value="w.id" filter variant="outlined" size="large">{{ w.nickname }}</v-chip>
              </v-chip-group>
              <p v-else class="text-muted text-caption mb-0">{{ t('production.noWashers') }}</p>
            </div>
          </v-input>
          <!-- Whose tanks (the logo on the tank tells): agents' tanks become their full tanks waiting for pickup,
               plant tanks become the plant's full tanks ready to go. Counted per person: each washer's own rows. -->
          <div v-if="countMode === 'together' || form.worker_ids.length" class="form-section mt-5">{{ t('ux.washTanks') }}</div>
          <div v-if="countMode === 'together' || form.worker_ids.length" class="owner-box">
            <span class="field-label">{{ t('production.whoseTanks') }}</span>
            <!-- agents' tanks waiting: a tap puts them on the first washer's rows (change the washer or number if need be) -->
            <div v-if="countMode === 'each' && waitingAgents.length" class="waiting-note">
              <span class="text-muted">{{ t('production.waitingTap') }}</span>
              <v-chip v-for="a in waitingAgents" :key="a.id" size="small" variant="tonal" color="primary" prepend-icon="mdi-plus" :disabled="rows.some((r) => r.owner === a.id)" @click="takeAgent(a)">{{ a.name }} {{ qty(a.unwashed) }}</v-chip>
            </div>
            <template v-for="grp in rowGroups" :key="grp.emp ?? 'all'">
              <div v-if="grp.emp" class="grp-name">{{ washers.find((w) => w.id === grp.emp)?.nickname }}</div>
              <div v-for="r in grp.rows" :key="r.key" class="owner-row">
                <v-autocomplete v-model="r.owner" :items="ownerItems" :item-props="ownerProps" auto-select-first :label="t('production.owner')" density="compact" hide-details="auto" class="owner-pick" />
                <v-text-field v-model.number="r.qty" type="number" min="1" inputmode="numeric" :label="req(t('production.tanksDone'))" density="compact" hide-details="auto" class="owner-qty" :error-messages="check.msg(`r${r.key}`)" />
                <v-btn icon="mdi-close" variant="text" size="small" :disabled="grp.rows.length === 1" :aria-label="t('common.remove')" @click="removeRow(r)" />
              </div>
              <v-btn variant="text" size="small" prepend-icon="mdi-plus" class="mb-1" @click="addRow(grp.emp)">{{ t('production.addOwner') }}</v-btn>
            </template>
            <div v-for="m in check.msg('rows_dup')" :key="m" class="text-error text-caption">{{ m }}</div>
            <div v-for="m in check.msg('each_total')" :key="m" class="text-error text-caption">{{ m }}</div>
            <div class="owner-total">
              <span>{{ ownerSummary }}</span>
              <span class="num">{{ t('production.totalTanks', { n: qty(rowTotal) }) }}</span>
            </div>
            <div v-if="splitHint" class="text-muted text-caption">{{ splitHint }}</div>
            <div v-if="overEmpties" class="text-error text-caption">{{ overEmpties }}</div>
            <div v-for="w in overAgents" :key="w.id" :class="strict ? 'text-error' : 'text-warning'" class="text-caption">{{ t(strict ? 'production.overUnwashedStrict' : 'production.overUnwashed', { name: w.name, n: qty(w.unwashed), qty: qty(w.qty) }) }}</div>
          </div>
          <div class="form-section mt-5">{{ t('ux.washOther') }}</div>
          <!-- caps and note share one row (the caps field used to sit alone in a half-empty row) -->
          <div class="grid-2">
            <v-text-field v-model.number="form.caps_used" type="number" min="0" :label="t('production.capsUsed')" :error-messages="check.msg('caps_used', capsMsg)" :hint="capStock ? t('production.capsOnHand', { n: qty(capStock.stock_qty) }) : ''" persistent-hint class="hint-gap" />
            <v-text-field v-model="form.note" :label="t('common.note')" />
          </div>
          <p v-if="capsForgot" class="text-warning text-caption caps-warn" role="status"><v-icon icon="mdi-alert-outline" size="16" />{{ capsForgot }}</p>
          <p v-if="dupWarn" class="text-warning text-caption caps-warn" role="status"><v-icon icon="mdi-content-duplicate" size="16" />{{ dupWarn }}</p>
        </v-card-text>
        <v-card-actions>
          <span class="req-note">{{ t('check.requiredNote') }}</span>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="formOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(trySave)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- The duplicate and caps reminders sit low in a long form; ask once before saving so they are not missed -->
    <v-dialog v-model="warnOpen" max-width="440" persistent>
      <v-card>
        <DialogHeader :title="t('production.checkTitle')" icon="mdi-alert-outline" tone="warning" @close="warnOpen = false" />
        <v-card-text class="pt-4">
          <p v-for="w in warnings" :key="w" class="warn-line">{{ w }}</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="warnOpen = false">{{ t('pay.back') }}</v-btn>
          <v-btn color="primary" variant="flat" prepend-icon="mdi-check" autofocus @click="warnOpen = false; save()">{{ t('production.saveAnyway') }}</v-btn>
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
            <template v-if="openBatch.plant_qty != null && !(openBatch.lines || []).length"><dt>{{ t('production.whose') }}</dt><dd>{{ t('production.splitLine', { agent: qty(openBatch.qty_washed - openBatch.plant_qty), plant: qty(openBatch.plant_qty) }) }}</dd></template>
            <template v-if="openBatch.caps_used"><dt>{{ t('production.capsUsed') }}</dt><dd>{{ qty(openBatch.caps_used) }}</dd></template>
            <template v-if="openBatch.note"><dt>{{ t('common.note') }}</dt><dd>{{ openBatch.note }}</dd></template>
            <template v-if="openBatch.status === 'VOID'"><dt>{{ t('void.reason') }}</dt><dd class="text-error">{{ openBatch.void_reason }}</dd></template>
          </dl>
          <v-table v-if="(openBatch.lines || []).length" density="compact" class="mt-3">
            <thead><tr><th>{{ t('production.owner') }}</th><th v-if="openBatch.lines[0].employee">{{ t('production.worker') }}</th><th class="num">{{ t('production.tanksDone') }}</th></tr></thead>
            <tbody>
              <tr v-for="l in openBatch.lines" :key="l.id">
                <td>{{ l.customer ? l.customer.name : t('production.plantOwner') }}</td>
                <td v-if="openBatch.lines[0].employee">{{ l.employee?.nickname }}</td>
                <td class="num">{{ qty(l.qty) }}</td>
              </tr>
            </tbody>
          </v-table>
          <v-table density="compact" class="mt-3">
            <thead><tr><th>{{ t('production.worker') }}</th><th class="num">{{ t('production.share') }}</th><th class="num">{{ t('production.wage') }}</th></tr></thead>
            <tbody>
              <tr v-for="w in openBatch.workers" :key="w.id">
                <td>{{ w.employee.nickname }}</td>
                <td class="num">{{ shareTanks(w.share_qty_x100) }}</td>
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
import { useDisplay } from 'vuetify';
import { mobileKeep } from '@/utils/mobileCards';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useListSum } from '@/composables/useListSum';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import PageHeader from '@/components/PageHeader.vue';
import AppTabs from '@/components/AppTabs.vue';
import ExportButton from '@/components/ExportButton.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import { addDays, kip, laoHour, qty, shareTanks, shortDate, todayISO, req } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import { useSimpleStore } from '@/stores/simple';
import TankIntakesTab from '@/components/stock/TankIntakesTab.vue';

const { t } = useI18n();
const auth = useAuthStore();
const simple = useSimpleStore();
const { xs } = useDisplay();
const tabItems = computed(() => [
  { value: 'batches', title: t('production.tabBatches') },
  { value: 'intakes', title: t('intake.tab'), show: !simple.on }, // the simple view leaves out agents' tanks
  { value: 'reconcile', title: t('production.tabReconcile') },
]);
const notify = useNotifyStore();
const toMessage = useApiError();
const employees = useLookup('employees');
const customers = useLookup('customers');

const today = todayISO();
const route = useRoute();
// Free tanks over the range (the API totals leave this column out)
const recFree = computed(() => rec.days.reduce((n, d) => n + (d.tanks_free || 0), 0));
// ?tab=intakes from the dashboard; ?tab=compare is a second name for the reconcile tab (its title reads ທຽບ)
const tabAsked = route.query.tab === 'compare' ? 'reconcile' : route.query.tab;
const tab = ref(['batches', 'intakes', 'reconcile'].includes(tabAsked) && !(simple.on && tabAsked === 'intakes') ? tabAsked : 'batches');
const router = useRouter();
// wash pay lives on the payroll page only (owner, 2026-12-11): an old ?tab=wages link goes there
if (route.query.tab === 'wages' && auth.can('payroll.manage')) router.replace({ name: 'payroll' });
const intakes = ref(null);
const list = useList('/production/batches', { date_from: addDays(today, -6), date_to: today, status: null });

// Strip above the table: every wash record the filters match (void ones not counted)
const listSum = useListSum(list, '/production/batches', (rows) => {
  const live = rows.filter((r) => r.status !== 'VOID');
  const add = (k) => live.reduce((a, r) => a + Number(r[k] || 0), 0);
  return { count: live.length, voided: rows.length - live.length, washed: add('qty_washed'), wage: add('wage_total') };
});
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
// Phone cards: who washed on top with the wage at the right, the date and tanks under it
const batchHeaders = computed(() => mobileKeep([
  { title: t('common.date'), key: 'batch_date', sortable: false },
  { title: t('production.workers'), key: 'workers', sortable: false },
  { title: t('production.qtyWashed'), key: 'qty_washed', align: 'end', sortable: false },
  { title: t('production.wageTotal'), key: 'wage_total', align: 'end', sortable: false },
], ['workers', 'batch_date', 'qty_washed', 'wage_total'], { amount: 'wage_total' }));

// Reconcile
const rec = reactive({ from: addDays(today, -6), to: today, days: [], totals: {}, loading: false, error: '' });
// washed − sent: 0 matches, + washed more than went out (full tanks kept), − more went out than was washed
const diffTone = (v) => (v === 0 ? 'text-success' : v > 0 ? 'text-info' : 'text-error');
const recHeaders = computed(() => mobileKeep([
  { title: t('common.date'), key: 'date', sortable: false },
  { title: t('production.washed'), key: 'washed', align: 'end', sortable: false },
  { title: t('production.tanksOut'), key: 'tanks_out', align: 'end', sortable: false },
  { title: t('production.tanksWater'), key: 'tanks_water', align: 'end', sortable: false },
  ...(recFree.value ? [{ title: t('production.tanksFree'), key: 'tanks_free', align: 'end', sortable: false }] : []),
  { title: t('production.diff'), key: 'diff', align: 'end', sortable: false },
], ['date', 'washed', 'tanks_out', 'diff']));
async function loadRec() {
  if (!rec.from || !rec.to) return;
  rec.loading = true;
  rec.error = '';
  try {
    const res = await api(`/production/reconcile?date_from=${rec.from}&date_to=${rec.to}`);
    rec.days = [...res.days].reverse(); // newest day first, like every other list
    rec.totals = res.totals;
  } catch (err) {
    rec.days = [];
    rec.error = toMessage(err);
  } finally {
    rec.loading = false;
  }
}

// immediate: a link straight to ?tab=reconcile loads its data too (it showed empty before)
watch(tab, (v) => {
  if (v === 'reconcile') loadRec();
}, { immediate: true });
watch(() => [rec.from, rec.to], loadRec);

// New batch
const formOpen = ref(false);
// ?new=1 (ບັນທຶກການລ້າງ on the dashboard) opens the form once, then leaves the address clean.
// Checked once mounted, so the form's own watchers below are in place to fill it.
// From a sale (ລ້າງກ່ອນ): &agent=<id>&qty=<n> fill that agent's row, &back=sale returns to the bill once the form closes
const fromSale = ref(null);
// &back=<path> (the dashboard's ບັນທຶກການລ້າງ): the form returns there once saved or closed; same-app paths only
const backPath = ref(null);
function openFromQuery() {
  if (route.query.new !== '1') return;
  const back = route.query.back;
  backPath.value = typeof back === 'string' && back !== 'sale' && /^\/(?![/\\])/.test(back) ? back : null;
  const agent = Number(route.query.agent);
  const n = Number(route.query.qty);
  fromSale.value = Number.isInteger(agent) && agent > 0
    ? { agent, qty: Number.isInteger(n) && n > 0 ? n : null, back: route.query.back === 'sale', pending: true }
    : null;
  if (auth.can('production.manage')) formOpen.value = true;
  const { new: _, agent: __, qty: ___, back: ____, ...rest } = route.query;
  router.replace({ query: rest });
}
onMounted(openFromQuery);
watch(() => route.query.new, openFromQuery);
const saving = ref(false);
const formError = ref('');
const form = reactive({ worker_ids: [] });
// Wash pay is counted per person (each paid for their own tanks) or, when a team worked together,
// as one total split equally
const countMode = ref('each');
// Rows: whose tanks (0 = plant, else the agent's id) and how many; counted per person, each row also has its washer
const rows = reactive([]);
let rowKey = 0;
const PLANT = 0;
const newRow = (emp, owner = PLANT, n = null) => ({ key: ++rowKey, emp, owner, qty: n });
// The team rarely changes from day to day: the last count mode and washers are kept on this device and picked again
const TEAM_KEY = 'wash.lastTeam';
function lastTeam() {
  try {
    const v = JSON.parse(localStorage.getItem(TEAM_KEY) || 'null');
    // checked against the washer list once it is loaded (a page opened straight on the form may not have it yet)
    const ids = (v?.worker_ids || []).filter((id) => !washers.value.length || washers.value.some((w) => w.id === id));
    return { mode: v?.mode === 'together' ? 'together' : 'each', ids };
  } catch {
    return { mode: 'each', ids: [] };
  }
}
watch(formOpen, (open) => {
  if (!open) {
    // saved or closed: back to the bill that sent us here
    if (fromSale.value?.back) router.push({ name: 'sales', query: { resume: '1' } });
    else if (backPath.value) router.push(backPath.value);
    fromSale.value = null;
    backPath.value = null;
    return;
  }
  const team = lastTeam();
  Object.assign(form, { batch_date: today, shift: laoHour() < 12 ? 'MORNING' : 'EVENING', caps_used: 0, worker_ids: [], note: '' });
  countMode.value = team.mode;
  rows.splice(0);
  form.worker_ids = team.ids;
  formError.value = '';
  check.reset();
  Promise.all([loadAgents(), new Promise((r) => { setTimeout(r, 350); })]).then(focusFirstQty);
});
// the team is remembered: the first number still missing is the next thing to type (a first use starts with the washers)
function focusFirstQty() {
  if (!formOpen.value) return;
  const boxes = [...document.querySelectorAll('.v-overlay--active .owner-qty input')];
  boxes.find((el) => !el.value)?.focus();
}
const okQty = (n) => Number.isInteger(n) && n > 0;

// Agents with tanks at the plant, and how many are not washed yet (to pick from and to prefill)
const agents = ref([]);
// Plant tanks: empties at the plant once the full tanks are counted (null before: nothing to hold the wash to)
const plantEmpty = ref(null);
async function loadAgents() {
  agents.value = [];
  plantEmpty.value = null;
  try {
    const s = await api('/tank-stock');
    agents.value = s.agents;
    plantEmpty.value = s.full.counted ? s.empty_at_plant : null;
  } catch {
    agents.value = []; // the list of owners still has every active agent from the lookup
  }
  // counted together: fill the waiting agents in unless someone already typed a number
  if (countMode.value === 'together' && rows.every((r) => !okQty(r.qty))) prefillTogether();
  applyFromSale();
}
// The agent's row from the sale: counted together it joins the team's rows, per person it goes to the
// first washer (once one is picked). At least the tanks the bill is short; all that wait when more do.
function applyFromSale() {
  const f = fromSale.value;
  if (!f?.pending) return;
  const n = Math.max(f.qty || 0, unwashedOf(f.agent)) || null;
  if (countMode.value === 'together') {
    const row = rows.find((r) => r.owner === f.agent);
    if (row) row.qty = n; else rows.unshift(newRow(null, f.agent, n));
  } else {
    const emp = form.worker_ids[0];
    if (emp == null) return;
    const blank = rows.find((r) => r.emp === emp && r.owner === PLANT && !okQty(r.qty));
    if (blank) { blank.owner = f.agent; blank.qty = n; } else rows.push(newRow(emp, f.agent, n));
  }
  f.pending = false;
}
const allAgents = computed(() => customers.items.value.filter((c) => c.category === 'AGENT' && c.is_active));
const unwashedOf = (id) => agents.value.find((a) => a.id === id)?.unwashed || 0;
const ownerItems = computed(() => [
  { value: PLANT, title: t('production.plantOwner') },
  // agents with tanks waiting to be washed first; code + name so an agent named like a plant is not taken for ours
  ...[...allAgents.value].sort((x, y) => (unwashedOf(y.id) > 0) - (unwashedOf(x.id) > 0)).map((a) => ({ value: a.id, title: `${a.code} · ${a.name}` })),
]);
const ownerProps = (item) => {
  if (item.value === PLANT) return { subtitle: plantEmpty.value == null ? t('production.plantSub') : t('production.plantEmptyN', { n: qty(Math.max(0, plantEmpty.value)) }) };
  return { subtitle: unwashedOf(item.value) > 0 ? `${t('production.agentTag')} · ${t('production.unwashedN', { n: qty(unwashedOf(item.value)) })}` : t('production.agentTag') };
};

// Counted together: one row per agent whose tanks are waiting to be washed, plus a row for plant tanks
function prefillTogether() {
  rows.splice(0);
  for (const a of agents.value.filter((x) => x.unwashed > 0)) rows.push(newRow(null, a.id, a.unwashed));
  rows.push(newRow(null, PLANT));
}
watch(countMode, (mode) => {
  rows.splice(0);
  if (mode === 'together') prefillTogether();
  else form.worker_ids.forEach((id) => rows.push(newRow(id)));
});
// Counted per person: a washer picked gets a first row, one taken off loses theirs
watch(() => [...form.worker_ids], (ids) => {
  if (countMode.value !== 'each') return;
  for (let i = rows.length - 1; i >= 0; i -= 1) if (!ids.includes(rows[i].emp)) rows.splice(i, 1);
  for (const id of ids) if (!rows.some((r) => r.emp === id)) rows.push(newRow(id));
  applyFromSale();
});
const rowGroups = computed(() => (countMode.value === 'each'
  ? form.worker_ids.map((id) => ({ emp: id, rows: rows.filter((r) => r.emp === id) }))
  : [{ emp: null, rows }]));
// Counted per person the washer of an agent's tanks is not known: the waiting agents are offered as chips
const waitingAgents = computed(() => agents.value.filter((a) => a.unwashed > 0));
function takeAgent(a) {
  const emp = form.worker_ids[0];
  if (emp == null) return;
  const blank = rows.find((r) => r.emp === emp && r.owner === PLANT && !okQty(r.qty));
  if (blank) { blank.owner = a.id; blank.qty = a.unwashed; } else rows.push(newRow(emp, a.id, a.unwashed));
}
// Plant tanks washed with no caps entered: a reminder only (not every refill takes a new cap)
// The same team, shift and count already recorded that day: said once (a second wash really can happen), never refused
const sameDay = ref([]);
let dupSeq = 0;
watch(() => [formOpen.value, form.batch_date], async ([open, day]) => {
  sameDay.value = [];
  if (!open || !day) return;
  const mine = ++dupSeq;
  try {
    const res = await api(`/production/batches?date_from=${day}&date_to=${day}&limit=100`);
    if (mine === dupSeq) sameDay.value = res.data.filter((b) => b.status !== 'VOID');
  } catch {
    sameDay.value = []; // only a reminder
  }
});
const dupWarn = computed(() => {
  if (!rowTotal.value) return '';
  const ids = [...form.worker_ids].sort().join(',');
  const twin = sameDay.value.find((b) => b.shift === form.shift && b.qty_washed === rowTotal.value
    && b.workers.map((w) => w.employee_id ?? w.employee?.id).sort().join(',') === ids);
  return twin ? t('production.dupWash', { no: twin.batch_no, shift: t(`shift.${twin.shift}`), n: qty(twin.qty_washed) }) : '';
});
const plantWashed = computed(() => rows.filter((r) => r.owner === PLANT && okQty(r.qty)).reduce((n, r) => n + r.qty, 0));
const capsForgot = computed(() => (plantWashed.value > 0 && !form.caps_used ? t('production.capsForgot', { n: qty(plantWashed.value) }) : ''));
// Caps start at one per plant tank washed and follow the count while the user has not typed their own number
// (a refill that keeps its cap is entered by changing it; the reminder above stays for a 0)
let capsAuto = true;
watch(plantWashed, (n) => { if (capsAuto && formOpen.value) form.caps_used = n; });
watch(() => form.caps_used, (v) => { if (v !== plantWashed.value) capsAuto = false; });
watch(formOpen, (open) => { if (open) capsAuto = true; });
function addRow(emp) {
  const used = rows.filter((r) => r.emp === emp).map((r) => r.owner);
  const free = ownerItems.value.find((o) => !used.includes(o.value));
  rows.push(newRow(emp, free ? free.value : PLANT));
}
function removeRow(r) {
  rows.splice(rows.indexOf(r), 1);
}
const rowTotal = computed(() => rows.reduce((s, r) => s + (okQty(r.qty) ? r.qty : 0), 0));
const byOwner = computed(() => {
  const map = new Map();
  for (const r of rows) if (okQty(r.qty)) map.set(r.owner, (map.get(r.owner) || 0) + r.qty);
  return map;
});
const ownerName = (id) => {
  if (id === PLANT) return t('production.plantOwner');
  const a = allAgents.value.find((x) => x.id === id);
  return a ? `${a.code} · ${a.name}` : '';
};
const ownerSummary = computed(() => [...byOwner.value].map(([id, n]) => `${ownerName(id)} ${qty(n)}`).join(' · '));
// Washing more of an agent's tanks than are waiting: refused once the full tanks are counted (the API holds the
// same rule), only said before that
const overAgents = computed(() => [...byOwner.value].filter(([id, n]) => id !== PLANT && n > unwashedOf(id))
  .map(([id, n]) => ({ id, name: ownerName(id), unwashed: unwashedOf(id), qty: n })));
const strict = computed(() => plantEmpty.value != null);
const overEmpties = computed(() => {
  const n = byOwner.value.get(PLANT) || 0;
  return strict.value && n > plantEmpty.value ? t('production.overEmpties', { n: qty(Math.max(0, plantEmpty.value)), qty: qty(n) }) : '';
});
const splitHint = computed(() => (countMode.value === 'together' && form.worker_ids.length > 1 && rowTotal.value
  ? t('production.splitHint', { n: form.worker_ids.length, each: shareTanks(Math.floor((rowTotal.value * 100) / form.worker_ids.length)) })
  : ''));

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
    each_total: rowTotal.value > MAX_WASHED && { key: 'totalMax', params: { n: MAX_WASHED.toLocaleString('en-US') } },
  };
  rows.forEach((r) => { out[`r${r.key}`] = wholeNumber(r.qty, { max: MAX_WASHED }); });
  const keys = rows.map((r) => `${r.emp}:${r.owner}`);
  out.rows_dup = new Set(keys).size !== keys.length && 'ownerTwice';
  out.empties = overEmpties.value && { text: overEmpties.value };
  if (strict.value) overAgents.value.forEach((w) => { out[`agent${w.id}`] = { text: t('production.overUnwashedStrict', { name: w.name, n: qty(w.unwashed), qty: qty(w.qty) }) }; });
  return out;
});

const warnOpen = ref(false);
const warnings = computed(() => [dupWarn.value, capsForgot.value].filter(Boolean));
function trySave() {
  if (warnings.value.length) warnOpen.value = true;
  else save();
}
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
        note: form.note,
        lines: rows.map((r) => ({ ...(r.emp && { employee_id: r.emp }), customer_id: r.owner === PLANT ? null : r.owner, qty: r.qty })),
        ...(countMode.value === 'together' && { worker_ids: form.worker_ids }),
      },
    });
    localStorage.setItem(TEAM_KEY, JSON.stringify({ mode: countMode.value, worker_ids: [...form.worker_ids] }));
    formOpen.value = false;
    notify.success(t('production.saved', { no: batch.batch_no, wage: kip(batch.wage_total) }));
    list.load(); // the toast names the record; no detail window to close after every wash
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
.waiting-note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  margin: 0 0 var(--sp-3);
  font-size: var(--fs-sm);
}
.warn-line {
  margin: 0 0 var(--sp-2);
}
.washer-pick {
  width: 100%;
}
.washer-pick :deep(.v-chip--variant-outlined) {
  border-color: var(--c-border-strong, var(--c-border));
}
.washer-pick :deep(.washer-on) {
  background: var(--c-primary-soft, rgba(15, 98, 118, 0.1));
  border-color: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-primary));
}
.caps-warn {
  display: flex;
  gap: var(--sp-1);
  align-items: center;
  margin: var(--sp-1) 0 0;
}
.mode-hint {
  font-size: var(--fs-xs);
  margin: var(--sp-2) 0 var(--sp-3);
}
.owner-box {
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
  padding: var(--sp-2) var(--sp-3);
}
.grp-name {
  font-weight: 600;
  margin: var(--sp-2) 0 var(--sp-1);
  overflow-wrap: anywhere;
}
.owner-row {
  display: flex;
  align-items: flex-start;
  gap: var(--sp-2);
  padding: var(--sp-1) 0;
}
.owner-pick {
  flex: 1 1 auto;
  min-width: 0;
}
.owner-qty {
  flex: 0 0 120px;
}
.owner-total {
  display: flex;
  justify-content: space-between;
  gap: var(--sp-3);
  flex-wrap: wrap;
  border-top: 1px solid var(--c-border);
  margin-top: var(--sp-1);
  padding-top: var(--sp-2);
  font-weight: 600;
  color: var(--c-navy);
  font-size: var(--fs-sm);
}
@media (max-width: 600px) {
  .owner-qty {
    flex-basis: 96px;
  }
}
</style>
