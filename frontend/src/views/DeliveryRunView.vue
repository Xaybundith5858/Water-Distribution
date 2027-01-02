<template>
  <div>
    <v-btn variant="text" size="small" prepend-icon="mdi-arrow-left" class="back" to="/delivery">{{ t('delivery.back') }}</v-btn>

    <ErrorState v-if="loadError" :message="loadError" class="mb-4" @retry="load()" />
    <v-skeleton-loader v-if="!run && !loadError" type="article" />

    <template v-if="run">
      <PageHeader :title="run.run_no" :subtitle="headerSub">
        <StatusChip :value="run.status" class="mr-1" />
        <template v-if="isOpen && canManage">
          <v-btn variant="outlined" prepend-icon="mdi-account-plus-outline" @click="openAdd">{{ t('delivery.addStop') }}</v-btn>
          <v-btn color="primary" :variant="s.pending ? 'outlined' : 'flat'" prepend-icon="mdi-flag-checkered" @click="openClose">{{ t('delivery.closeRun') }}</v-btn>
        </template>
        <v-menu v-if="canManage && run.status !== 'VOID'">
          <template #activator="{ props: menu }">
            <v-btn v-bind="menu" icon="mdi-dots-vertical" variant="text" :aria-label="t('delivery.more')" />
          </template>
          <v-list density="compact">
            <v-list-item prepend-icon="mdi-cancel" :title="t('delivery.voidRun')" @click="voidOpen = true" />
          </v-list>
        </v-menu>
      </PageHeader>

      <v-card class="mb-4">
        <div class="figures-row">
          <div class="fig">
            <span class="fig-label">{{ t('delivery.done') }}</span>
            <b class="num">{{ s.delivered_stops }} <span class="of">/ {{ s.stops }}</span></b>
          </div>
          <div class="fig">
            <span class="fig-label">{{ t('delivery.tanksOut') }}</span>
            <b class="num">{{ qty(s.tanks_delivered) }} <span class="of">/ {{ qty(run.qty_loaded) }}</span></b>
          </div>
          <div class="fig">
            <span class="fig-label">{{ run.status === 'CLOSED' ? t('delivery.returned') : t('delivery.tanksLeft') }}</span>
            <b class="num">{{ qty(run.status === 'CLOSED' ? run.qty_returned_full : s.tanks_left) }}</b>
            <span v-if="s.empties_returned" class="fig-sub">{{ t('delivery.emptiesOnTruck', { n: qty(s.empties_returned) }) }}</span>
          </div>
          <div class="fig">
            <span class="fig-label">{{ t('delivery.billed') }}</span>
            <b class="num">{{ s.billed ? kip(s.billed) : '—' }}</b>
          </div>
          <div class="fig">
            <span class="fig-label">{{ t('delivery.collected') }}</span>
            <b class="num">{{ s.collected ? kip(s.collected) : '—' }}</b>
          </div>
          <div class="fig">
            <span class="fig-label">{{ t('delivery.unpaid') }}</span>
            <b class="num" :class="{ warn: s.unpaid > 0 }">{{ s.unpaid ? kip(s.unpaid) : '—' }}</b>
          </div>
        </div>
      </v-card>

      <v-card>
        <div class="card-head stops-head">
          <h2>{{ t('delivery.stops') }}</h2>
          <v-btn-toggle v-model="view" mandatory density="compact" variant="outlined" divided color="primary">
            <v-btn value="todo">{{ t('delivery.filterTodo') }} <span class="tcount">{{ s.pending }}</span></v-btn>
            <v-btn value="done">{{ t('delivery.filterDone') }}</v-btn>
            <v-btn v-if="unpaidCount" value="unpaid">{{ t('delivery.filterUnpaid') }} <span class="tcount warn">{{ unpaidCount }}</span></v-btn>
            <v-btn value="all">{{ t('delivery.filterAll') }}</v-btn>
          </v-btn-toggle>
        </div>
        <!-- a long run: find a house by name, code, village, phone or bill number instead of scrolling -->
        <div v-if="run.stops.length > SEARCH_FROM" class="stop-search">
          <v-text-field v-model="q" :placeholder="t('delivery.searchStops')" prepend-inner-icon="mdi-magnify" clearable hide-details density="compact" variant="outlined" autocomplete="off" />
        </div>

        <EmptyState v-if="!run.stops.length" icon="mdi-map-marker-off-outline" :title="t('delivery.emptyStops')" compact />
        <EmptyState v-else-if="view === 'todo' && !shown.length && isOpen" icon="mdi-check-all" :title="t('delivery.allDone')" compact />
        <div v-else-if="!shown.length" class="text-muted pa-5">{{ q ? t('delivery.noMatch', { q }) : t('delivery.noneHere') }}</div>

        <ol v-else class="stops">
          <li v-for="st in shown" :key="st.id" class="stop" :class="`is-${st.status.toLowerCase()}`">
            <span class="seq">{{ st.seq }}</span>
            <div class="main">
              <div class="name">
                <span class="text-muted">{{ st.customer.code }}</span> {{ st.customer.name }}
                <span v-if="st.carried_from_id" class="tag">{{ t('delivery.fromRun', { no: st.carriedFrom?.run?.run_no }) }}</span>
              </div>
              <div class="cell-sub">{{ [st.customer.village, st.customer.address].filter(Boolean).join(' · ') || '—' }}</div>
              <div class="meta">
                <span v-if="st.qty_planned" class="tag info">{{ t('delivery.ordered', { n: st.qty_planned }) }}</span>
                <!-- no amount ordered: the tanks on their last bill, the number the deliver form starts from -->
                <span v-else-if="st.status === 'PENDING' && st.last_qty" class="tag info">{{ t('delivery.usualQty', { n: qty(st.last_qty) }) }}</span>
                <span v-if="st.qty_owed" class="tag warn">{{ t('delivery.owedRest', { n: st.qty_owed }) }}</span>
                <!-- the empties to collect: the plant's tanks this customer holds -->
                <span v-if="st.status === 'PENDING' && st.customer.tanks_held > 0" class="tag info">{{ t('sales.tanksHeldNow', { n: qty(st.customer.tanks_held) }) }}</span>
                <span v-if="st.status === 'PENDING' && st.customer.balance_due > 0" class="tag warn">{{ t('delivery.oldDebt', { amount: kip(st.customer.balance_due) }) }}</span>
                <span v-if="st.note || st.customer.note" class="note">{{ st.note || st.customer.note }}</span>
              </div>

              <!-- What happened at this stop -->
              <button v-if="st.sale" type="button" class="result" @click="saleId = st.sale.id">
                <span>{{ st.sale.sale_no }} · {{ qty(st.tanks) }} {{ t('common.tanks') }}<template v-if="st.empties"> · {{ t('delivery.emptiesBack', { n: qty(st.empties) }) }}</template> · <b class="num">{{ kip(st.sale.grand_total) }}</b></span>
                <StatusChip :value="st.sale.payment_status" />
              </button>
              <div v-else-if="st.status === 'SKIPPED'" class="result plain">
                <StatusChip value="SKIPPED" /> <span class="text-muted">{{ st.skip_reason }}</span>
              </div>
              <div v-else-if="st.status === 'CARRIED'" class="result plain"><StatusChip value="CARRIED" /></div>
            </div>

            <div class="acts">
              <!-- delivered on credit, then the customer pays after all: straight to the payment form for this bill -->
              <v-btn v-if="owes(st) && canPay" color="primary" variant="flat" :prepend-icon="ICON.payment" @click="payStop(st)">{{ t('payments.new') }}</v-btn>
              <v-btn v-if="st.customer.phone" :href="`tel:${st.customer.phone}`" prepend-icon="mdi-phone-outline" variant="text" class="act-word" :title="st.customer.phone">{{ t('delivery.call') }}</v-btn>
              <v-btn v-if="mapUrl(st.customer)" :href="mapUrl(st.customer)" target="_blank" rel="noopener" prepend-icon="mdi-navigation-variant-outline" variant="text" class="act-word">{{ t('delivery.navigate') }}</v-btn>
              <!-- standing at the door: one tap saves this house's map pin (asks first when it has one) -->
              <v-btn v-if="canManage && run.status !== 'VOID'" :prepend-icon="pinned(st.customer) ? 'mdi-map-marker-check-outline' : 'mdi-map-marker-plus-outline'" variant="text" class="act-word" :loading="pinning === st.id" @click="askPin(st)">{{ pinned(st.customer) ? t('gps.repin') : t('gps.pin') }}</v-btn>
              <template v-if="isOpen && canManage">
                <template v-if="st.status === 'PENDING'">
                  <v-menu>
                    <template #activator="{ props: menu }">
                      <v-btn v-bind="menu" prepend-icon="mdi-swap-vertical" variant="text" class="act-word">{{ t('delivery.reorder') }}</v-btn>
                    </template>
                    <v-list density="compact">
                      <v-list-item prepend-icon="mdi-arrow-up" :title="t('delivery.moveUp')" @click="move(st, 'up')" />
                      <v-list-item prepend-icon="mdi-arrow-down" :title="t('delivery.moveDown')" @click="move(st, 'down')" />
                    </v-list>
                  </v-menu>
                  <v-btn variant="text" prepend-icon="mdi-skip-next-outline" class="act-word" @click="openSkip(st)">{{ t('delivery.skip') }}</v-btn>
                  <v-btn color="primary" variant="flat" prepend-icon="mdi-check" @click="delivering = st">{{ t('delivery.deliver') }}</v-btn>
                </template>
                <v-btn v-else-if="st.status === 'SKIPPED'" variant="text" prepend-icon="mdi-undo" :loading="busy === st.id" @click="reopen(st)">{{ t('delivery.reopen') }}</v-btn>
              </template>
            </div>
          </li>
        </ol>
      </v-card>
    </template>

    <v-dialog :model-value="!!repinFor" max-width="420" @update:model-value="!$event && (repinFor = null)">
      <v-card v-if="repinFor">
        <DialogHeader :title="t('gps.repin')" icon="mdi-map-marker-check-outline" @close="repinFor = null" />
        <v-card-text>{{ t('gps.replaceAsk', { name: repinFor.customer.name }) }}</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="repinFor = null">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" prepend-icon="mdi-crosshairs-gps" autofocus @click="pinStop(repinFor)">{{ t('gps.repin') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <DeliverDialog :run="run" :stop="delivering" @close="delivering = null" @saved="onDelivered" />
    <SaleDetailDialog :sale-id="saleId" @close="saleId = null" @changed="load" />

    <!-- Skip: one tap for the usual reasons -->
    <v-dialog :model-value="!!skipping" max-width="440" @update:model-value="!$event && (skipping = null)">
      <v-card v-if="skipping">
        <DialogHeader :title="t('delivery.skipTitle', { name: skipping.customer.name })" icon="mdi-skip-next-outline" tone="warning" :disabled="saving" @close="skipping = null" />
        <v-card-text>
          <v-alert v-if="dlgError" type="error" density="compact" class="mb-3">{{ dlgError }}</v-alert>
          <div class="reasons">
            <v-chip v-for="r in reasons" :key="r" :variant="skipReason === r ? 'flat' : 'outlined'" :color="skipReason === r ? 'primary' : undefined" @click="skipReason = r">{{ r }}</v-chip>
          </div>
          <v-text-field v-model="skipReason" :label="`${t('void.reason')} *`" class="mt-3" hide-details="auto" :error-messages="skipCheck.msg('reason')" @keyup.enter="skipCheck.submit(skip)" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="skipping = null">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="skipCheck.submit(skip)">{{ t('delivery.skip') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Add an on-call stop -->
    <v-dialog :fullscreen="xs" v-model="addOpen" max-width="480">
      <v-card>
        <DialogHeader :title="t('delivery.addStop')" :icon="ICON.customer" :disabled="saving" @close="addOpen = false" />
        <v-card-text>
          <p class="text-muted hint">{{ t('delivery.addStopHint') }}</p>
          <v-alert v-if="dlgError" type="error" density="compact" class="mb-3">{{ dlgError }}</v-alert>
          <v-autocomplete v-model="add.customer_id" :items="addable" item-title="label" item-value="id" :label="`${t('sales.customer')} *`" :loading="customers.loading.value" autofocus :error-messages="addCheck.msg('customer_id')" />
          <v-text-field v-model.number="add.qty_planned" type="number" min="1" inputmode="numeric" :label="t('delivery.qtyPlanned')" :error-messages="addCheck.msg('qty_planned')" />
          <v-text-field v-model="add.note" :label="t('common.note')" hide-details />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="addOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="addCheck.submit(addStop)">{{ t('common.add') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Close: count the full tanks back -->
    <v-dialog v-model="closeOpen" max-width="440">
      <v-card v-if="run">
        <DialogHeader :title="`${t('delivery.closeRun')} · ${run.run_no}`" :subtitle="t('dlg.closeRun')" icon="mdi-flag-checkered" :disabled="saving" @close="closeOpen = false" />
        <v-card-text>
          <p class="text-muted hint">{{ t('delivery.closeHint') }}</p>
          <v-alert v-if="dlgError" type="error" density="compact" class="mb-3">{{ dlgError }}</v-alert>
          <v-text-field v-model.number="returned" type="number" min="0" :max="run.qty_loaded" inputmode="numeric" :label="`${t('delivery.returned')} *`" :error-messages="closeCheck.msg('returned')" :suffix="t('common.tanks')" :hint="t('delivery.expectedLeft', { n: Math.max(0, s.tanks_left) })" persistent-hint autofocus />
          <v-alert v-if="Number.isInteger(returned) && returned !== Math.max(0, s.tanks_left)" type="warning" variant="tonal" density="compact" class="mt-3">
            {{ t('delivery.returnGap', { n: Math.abs(returned - Math.max(0, s.tanks_left)) }) }}
          </v-alert>
          <v-alert v-if="s.empties_returned" type="info" variant="tonal" density="compact" class="mt-3">{{ t('delivery.emptiesExpected', { n: qty(s.empties_returned) }) }}</v-alert>
          <v-alert v-if="s.pending" type="info" variant="tonal" density="compact" class="mt-3">{{ t('delivery.willCarry', { n: s.pending }) }}</v-alert>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="closeOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="closeCheck.submit(closeRun)">{{ t('delivery.closeRun') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <VoidDialog v-if="run" v-model="voidOpen" :title="t('delivery.voidTitle', { no: run.run_no })" :action="voidRun" @done="onVoided" />
  </div>
</template>

<script setup>
import { useDisplay } from 'vuetify';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import DeliverDialog from '@/components/delivery/DeliverDialog.vue';
import SaleDetailDialog from '@/components/sales/SaleDetailDialog.vue';
import { kip, qty, shortDate, customerLabel } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import { routeLink, hereNow, WEAK_M } from '@/utils/geo';

const { t } = useI18n();
const { xs } = useDisplay(); // data-entry dialogs fill a phone screen, like the sale and wash forms
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const canManage = auth.can('delivery.manage');
const customers = useLookup('customers');

const run = ref(null);
const loadError = ref('');
const view = ref(['todo', 'done', 'unpaid', 'all'].includes(route.query.view) ? route.query.view : 'todo');
const delivering = ref(null);
const saleId = ref(null);
const skipping = ref(null);
const skipReason = ref('');
const addOpen = ref(false);
const add = reactive({ customer_id: null, qty_planned: null, note: '' });
const closeOpen = ref(false);
const returned = ref(null);
const voidOpen = ref(false);
const saving = ref(false);
const busy = ref(null);
const dlgError = ref('');

const s = computed(() => run.value?.summary || {});
const isOpen = computed(() => run.value?.status === 'OPEN');
const headerSub = computed(() => {
  const r = run.value;
  return [shortDate(r.run_date), t(`shift.${r.shift}`), r.vehicle?.plate_no, r.driver?.nickname].filter(Boolean).join(' · ');
});
const SEARCH_FROM = 8; // the search box shows once a run has more stops than this
const q = ref('');
// a delivered bill that still has money owing (a voided bill owes nothing)
const owes = (st) => !!st.sale && st.sale.status !== 'VOID' && Number(st.sale.balance_due) > 0;
const unpaidCount = computed(() => (run.value?.stops || []).filter(owes).length);
// last recorded first: a customer who decides to pay after all is nearly always the stop just done
const latestFirst = (a, b) => new Date(b.done_at || 0) - new Date(a.done_at || 0) || b.seq - a.seq;
const matches = (st, words) => {
  const c = st.customer;
  const text = [c.code, c.name, c.village, c.address, c.phone, st.sale?.sale_no].filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => text.includes(w));
};
const shown = computed(() => {
  let stops = run.value?.stops || [];
  if (view.value === 'todo') stops = stops.filter((x) => x.status === 'PENDING');
  else if (view.value === 'done') stops = stops.filter((x) => x.status !== 'PENDING').sort(latestFirst);
  else if (view.value === 'unpaid') stops = stops.filter(owes).sort(latestFirst);
  const words = (q.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? stops.filter((st) => matches(st, words)) : stops;
});
// the last unpaid bill paid: nothing left under the filter, so show what was recorded
watch(unpaidCount, (n) => {
  if (!n && view.value === 'unpaid') view.value = 'done';
});
const canPay = auth.can('payments.create');
function payStop(st) {
  // back here with the same filter, so the next unpaid house is where it was
  router.push({ name: 'payments', query: { customer: st.customer_id, sale: st.sale.id, back: `${route.path}?view=${view.value}` } });
}
// Usual skip reasons come from the editable list (Settings > Lists)
const skipList = useLookup('list-items', '&list_key=SKIP_REASON');
const reasons = computed(() => skipList.items.value.map((r) => r.name));
const addable = computed(() => {
  const onRun = new Set((run.value?.stops || []).map((x) => x.customer_id));
  return customers.items.value
    .filter((c) => c.category === 'RETAIL' && c.is_active && !onRun.has(c.id))
    .map((c) => ({ ...c, label: customerLabel(c) }));
});

// Google Maps: exact pin when the customer has coordinates, else a search by address
function mapUrl(c) {
  if (c.lat != null && c.lng != null) return routeLink(c.lat, c.lng);
  const q = [c.address, c.village, c.district].filter(Boolean).join(' ');
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : '';
}

async function load() {
  loadError.value = '';
  try {
    run.value = await api(`/delivery/runs/${route.params.id}`);
  } catch (err) {
    loadError.value = toMessage(err);
  }
}
onMounted(async () => {
  await load();
  if (run.value && run.value.status !== 'OPEN') view.value = 'all';
});
watch(() => route.params.id, (id) => id && load());

// Every action returns the whole run, so the page just takes the new state
async function act(path, body, okText) {
  saving.value = true;
  dlgError.value = '';
  try {
    run.value = await api(`/delivery/runs/${run.value.id}${path}`, { method: 'POST', body: body || {} });
    if (okText) notify.success(okText);
    return true;
  } catch (err) {
    dlgError.value = toMessage(err);
    return false;
  } finally {
    saving.value = false;
  }
}

function onDelivered(next) {
  const stop = next.stops.find((x) => x.id === delivering.value?.id);
  run.value = next;
  delivering.value = null;
  notify.success(t('delivery.delivered', { no: stop?.sale?.sale_no || '' }));
}

function openSkip(st) {
  dlgError.value = '';
  skipReason.value = '';
  skipCheck.reset();
  skipping.value = st;
}
const skipCheck = useFormCheck(() => ({ reason: need(skipReason.value) }));
const addCheck = useFormCheck(() => ({ customer_id: need(add.customer_id), qty_planned: wholeNumber(add.qty_planned, { required: false }) }));
const closeCheck = useFormCheck(() => ({
  returned: wholeNumber(returned.value, { min: 0 }) || (run.value && returned.value > run.value.qty_loaded && { key: 'max', params: { n: run.value.qty_loaded } }),
}));

async function skip() {
  if (!skipReason.value.trim()) return;
  if (await act(`/stops/${skipping.value.id}/skip`, { reason: skipReason.value.trim() }, `${t('delivery.skipped')} · ${skipping.value.customer.name}`)) skipping.value = null;
}

async function reopen(st) {
  busy.value = st.id;
  const ok = await act(`/stops/${st.id}/reopen`);
  busy.value = null;
  if (!ok) notify.error(dlgError.value);
}

// Map pin of the stop's house from the phone's GPS (only the customer's lat/lng change)
const pinning = ref(null);
const repinFor = ref(null);
const pinned = (c) => c.lat != null && c.lng != null;
function askPin(st) {
  if (pinned(st.customer)) repinFor.value = st;
  else pinStop(st);
}
async function pinStop(st) {
  repinFor.value = null;
  pinning.value = st.id;
  try {
    const here = await hereNow();
    const saved = await api(`/delivery/runs/${run.value.id}/stops/${st.id}/pin`, { method: 'POST', body: { lat: here.lat, lng: here.lng } });
    for (const x of run.value.stops) if (x.customer_id === saved.customer_id) Object.assign(x.customer, { lat: saved.lat, lng: saved.lng });
    if (here.accuracy > WEAK_M) notify.error(t('gps.weak', { n: here.accuracy }));
    else notify.success(t('gps.pinned', { name: st.customer.name, n: here.accuracy }));
  } catch (err) {
    notify.error(err.code && !err.status ? t(`gps.err.${err.code}`) : toMessage(err));
  } finally {
    pinning.value = null;
  }
}

async function move(st, direction) {
  if (!(await act(`/stops/${st.id}/move`, { direction }))) notify.error(dlgError.value);
}

function openAdd() {
  dlgError.value = '';
  Object.assign(add, { customer_id: null, qty_planned: null, note: '' });
  addCheck.reset();
  customers.refresh();
  addOpen.value = true;
}
async function addStop() {
  const body = { customer_id: add.customer_id, note: add.note || null };
  if (Number.isInteger(add.qty_planned) && add.qty_planned > 0) body.qty_planned = add.qty_planned;
  if (await act('/stops', body, t('delivery.added'))) {
    addOpen.value = false;
    view.value = 'todo';
  }
}

function openClose() {
  dlgError.value = '';
  returned.value = Math.max(0, s.value.tanks_left);
  closeCheck.reset();
  closeOpen.value = true;
}
async function closeRun() {
  if (await act('/close', { qty_returned_full: returned.value }, t('delivery.closed'))) {
    closeOpen.value = false;
    view.value = 'all';
  }
}

const voidRun = (reason) => api(`/delivery/runs/${run.value.id}/void`, { method: 'POST', body: { reason } });
function onVoided(next) {
  run.value = next;
  view.value = 'all';
  notify.success(t('common.voided'));
}
</script>

<style scoped>
.back {
  margin: 0 0 var(--sp-2) calc(-1 * var(--sp-2));
  color: var(--c-text-muted);
}
.figures-row {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
}
.fig {
  display: flex;
  flex-direction: column;
  padding: var(--sp-4) var(--sp-5);
  border-right: 1px solid var(--c-divider);
  min-width: 0;
}
.fig:last-child {
  border-right: 0;
}
.fig-label {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.fig b {
  font-size: var(--fs-xl);
  font-weight: 600;
  color: var(--c-navy);
  text-align: left;
  line-height: 1.35;
}
.fig .of {
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--c-text-muted);
}
.fig-sub {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.fig b.warn {
  color: var(--c-warning);
}
@media (max-width: 960px) {
  .figures-row {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .fig:nth-child(3) {
    border-right: 0;
  }
  .fig:nth-child(-n + 3) {
    border-bottom: 1px solid var(--c-divider);
  }
}
@media (max-width: 600px) {
  .fig {
    padding: var(--sp-3) var(--sp-4);
  }
  .fig b {
    font-size: var(--fs-lg);
  }
}
.tcount {
  margin-left: 6px;
  font-size: var(--fs-xs);
  padding: 0 6px;
  border-radius: 99px;
  background: var(--c-primary-soft);
}
.tcount.warn {
  background: var(--c-warning-soft);
}
.stop-search {
  padding: 0 var(--sp-4) var(--sp-3);
}
.stops {
  list-style: none;
  margin: 0;
  padding: 0;
}
.stop {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) auto;
  gap: var(--sp-3);
  align-items: start;
  padding: var(--sp-4) var(--sp-5);
  border-bottom: 1px solid var(--c-divider);
}
.stop:last-child {
  border-bottom: 0;
}
.stop.is-delivered .seq {
  background: var(--c-success-soft);
  border-color: transparent;
  color: var(--c-success);
}
.stop.is-skipped .name,
.stop.is-carried .name {
  color: var(--c-text-muted);
}
.seq {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 1px solid var(--c-border-strong);
  display: grid;
  place-items: center;
  font-weight: 600;
  font-size: var(--fs-sm);
  color: var(--c-navy);
  font-variant-numeric: tabular-nums;
}
.name {
  font-weight: 600;
  color: var(--c-navy);
  line-height: 1.45;
}
.meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-1) var(--sp-2);
  margin-top: var(--sp-1);
  align-items: center;
}
.meta:empty {
  display: none;
}
.tag {
  display: inline-block;
  padding: 0 8px;
  border-radius: 99px;
  background: #eef0f3;
  color: var(--c-text-muted);
  font-size: var(--fs-xs);
  font-weight: 500;
  line-height: 1.7;
  margin-left: var(--sp-1);
}
.meta .tag {
  margin-left: 0;
}
.tag.info {
  background: var(--c-info-soft);
  color: var(--c-info);
}
.tag.warn {
  background: var(--c-warning-soft);
  color: var(--c-warning);
}
.note {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  font-style: italic;
}
.result {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  margin-top: var(--sp-2);
  padding: var(--sp-1) var(--sp-3);
  border: 1px solid var(--c-border);
  border-radius: var(--r-sm);
  background: var(--c-surface-2);
  font: inherit;
  font-size: var(--fs-sm);
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.result:hover {
  border-color: var(--c-border-strong);
}
.result.plain {
  border: 0;
  background: none;
  padding: 0;
  cursor: default;
}
.acts {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--sp-1);
  flex-wrap: wrap;
}
/* tablets: the buttons go under the stop, so its tags sit side by side instead of stacking in a narrow column */
@media (min-width: 701px) and (max-width: 1023.98px) {
  .stop {
    grid-template-columns: 32px minmax(0, 1fr);
  }
  .acts {
    grid-column: 2;
    justify-content: flex-start;
  }
}
@media (max-width: 700px) {
  .stop {
    grid-template-columns: 32px minmax(0, 1fr);
    padding: var(--sp-3) var(--sp-4);
  }
  /* Actions go under the stop, full width, big enough for a thumb */
  .acts {
    grid-column: 1 / -1;
    justify-content: flex-start;
  }
  .acts .v-btn--variant-flat {
    flex: 1 1 100%; /* deliver gets its own full row under the tiles */
    order: 9;
  }
  /* call, navigate and move: 44px targets for a thumb on the road */
  .acts .v-btn--icon {
    width: 44px;
    height: 44px;
  }
  /* call / navigate / move / skip: one even row of tiles, icon over a full-size word (were 11-12px text links) */
  .acts .act-word {
    flex: 1 1 auto; /* longer words (ຍ້າຍລຳດັບ) take a little more of the row */
    min-width: 0;
    height: 56px;
    padding-inline: var(--sp-1);
    grid-template-areas: "prepend" "content";
    grid-template-columns: minmax(0, 1fr);
    background: var(--c-surface-2);
    border: 1px solid var(--c-border);
    font-size: var(--fs-sm);
  }
  .acts .act-word :deep(.v-btn__prepend) {
    margin: 0 0 2px;
    justify-self: center;
  }
  .acts .act-word :deep(.v-btn__content) {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }
  /* skip, deliver, reopen and the to-do / done / all toggle: 44px too (PRODUCT.md: driver screen) */
  .acts .v-btn,
  .stops-head .v-btn-toggle {
    min-height: 44px;
  }
  .stops-head .v-btn-toggle .v-btn {
    height: 44px;
  }
}
@media (max-width: 600px) {
  .stops-head {
    flex-wrap: wrap;
  }
  .stops-head .v-btn-toggle {
    width: 100%;
  }
  .stops-head .v-btn-toggle .v-btn {
    flex: 1 1 0;
    min-width: 0;
    padding: 0 var(--sp-1);
  }
  /* four tabs on a phone: the count sits closer so "ຄ້າງຈ່າຍ 3" fits */
  .tcount {
    margin-left: 3px;
    padding: 0 4px;
  }
}
.reasons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.hint {
  font-size: var(--fs-sm);
  margin-bottom: var(--sp-3);
}
</style>
