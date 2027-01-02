<template>
  <v-dialog :model-value="modelValue" max-width="760" scrollable persistent :fullscreen="smAndDown" @update:model-value="close">
    <v-card>
      <DialogHeader :title="t('delivery.newRun')" :subtitle="t('dlg.run')" :icon="ICON.delivery" :disabled="saving" @close="close" />
      <v-card-text class="pt-4">
        <v-alert v-if="error" type="error" density="compact" class="mb-4">{{ error }}</v-alert>
        <v-alert v-if="lookupsReady && !vehicleItems.length" type="warning" density="compact" class="mb-4">{{ t('delivery.noVehicle') }}</v-alert>
        <v-alert v-else-if="lookupsReady && !driverItems.length" type="warning" density="compact" class="mb-4">{{ t('delivery.noDriver') }}</v-alert>

        <!-- its own line above the fields: under the driver field it read as if it were about the driver shown there -->
        <v-alert v-if="myBusyRun" type="info" variant="tonal" density="compact" class="mb-4 me-busy">{{ t('delivery.meBusy', { no: myBusyRun.run_no }) }}</v-alert>
        <div class="form-grid">
          <DateField v-model="form.run_date" warn-old :label="req(t('common.date'))" :error-messages="check.msg('run_date')" />
          <v-select v-model="form.shift" :items="shiftItems" :label="req(t('sales.shift'))" :error-messages="check.msg('shift')" />
          <!-- the plate on the field (a narrow cell cut "plate · name" off); the name under it in the list.
               "this driver's last truck" sits on the picked value itself, not under the field where it read as the next field's label -->
          <v-select v-model="form.vehicle_id" :items="vehicleItems" item-title="label" item-value="id" class="truck-field" :item-props="vehicleProps" :label="req(t('delivery.vehicle'))" :error-messages="check.msg('vehicle_id')" @update:model-value="vehicleTouched = true">
            <template #selection>
              <span class="truck-pick">{{ pickedTruck }}<span v-if="lastTruckHint" class="truck-last">· {{ t('delivery.lastTruckShort') }}</span></span>
            </template>
          </v-select>
          <v-select v-model="form.driver_id" :items="driverItems" item-title="nickname" item-value="id" :item-props="busyProps('driver_id')" :label="req(t('delivery.driver'))" :no-data-text="t('delivery.noDriver')" :error-messages="check.msg('driver_id')" />
          <v-text-field v-model.number="form.qty_loaded" type="number" min="0" max="100000" inputmode="numeric" :label="req(t('delivery.loaded'))" :suffix="t('common.tanks')" :hint="poolHint" persistent-hint :error-messages="check.msg('qty_loaded', overPlant)" />
        </div>
        <!-- what the ticked stops usually take: their last bills + what is still owed; a suggestion to fill in, the count on the truck is typed -->
        <!-- with no bill behind any ticked stop there is no number to offer: only how many were left out -->
        <div v-if="suggest" class="suggest">
          <span class="text-muted"><template v-if="suggest.qty">{{ t('delivery.suggest', { n: fmt(suggest.qty) }) }}</template><template v-if="suggest.qty && suggest.unknown"> · </template><template v-if="suggest.unknown">{{ t('delivery.suggestUnknown', { n: suggest.unknown }) }}</template></span>
          <v-btn v-if="suggest.qty" size="small" variant="tonal" color="primary" :disabled="form.qty_loaded === suggest.qty" @click="form.qty_loaded = suggest.qty">{{ t('delivery.useSuggest', { n: fmt(suggest.qty) }) }}</v-btn>
        </div>
        <div v-else-if="!stopCount" class="suggest"><span class="text-muted">{{ t('delivery.noStopsYet') }}</span></div>

        <!-- Stops left from earlier runs go to the front of the queue -->
        <template v-if="carry.length">
          <div class="section-title">{{ t('delivery.carryover') }} <span class="text-muted hint">· {{ t('delivery.carryHint') }}</span></div>
          <div class="pick-list">
            <label v-for="s in carry" :key="s.id" class="pick">
              <input v-model="carryIds" type="checkbox" :value="s.id" />
              <span class="pick-main">
                <span class="pick-name"><span class="pick-code">{{ s.customer.code }}</span> {{ s.customer.name }}</span>
                <span class="cell-sub">{{ placeOf(s.customer) }} · {{ t('delivery.fromRun', { no: s.run.run_no }) }}<template v-if="s.status === 'DELIVERED'"> · <span class="text-warning">{{ t('delivery.owedRest', { n: s.qty_planned }) }}</span></template><template v-else-if="s.qty_planned"> · {{ t('delivery.ordered', { n: s.qty_planned }) }}</template></span>
              </span>
            </label>
          </div>
        </template>

        <div class="section-title">{{ t('delivery.route') }}</div>
        <v-alert v-if="routesLoaded && !routes.length" type="info" variant="tonal" density="compact">{{ t('delivery.noRoute') }}</v-alert>
        <template v-else>
          <v-select
            v-model="districtKey"
            :items="districtItems"
            :label="t('delivery.district')"
            :loading="!routesLoaded"
            hide-details
            class="mb-3"
          />
          <div v-if="district" class="villages">
            <span class="field-label">{{ t('delivery.villages') }}</span>
            <v-chip-group v-model="villageKeys" multiple column selected-class="village-on">
              <v-chip v-for="vl in district.villages" :key="vl.village_id ?? 'none'" :value="vl.village_id ?? 'none'" variant="outlined" size="small" filter>
                {{ vl.village || t('delivery.noVillage') }} <span class="chip-count">{{ vl.customers }}</span>
              </v-chip>
            </v-chip-group>
          </div>

          <template v-if="villageKeys.length">
            <div class="queue-head">
              <span class="field-label mb-0">{{ t('delivery.queue') }} <span class="hint">· {{ t('delivery.queueHint') }}</span></span>
              <span v-if="moved" class="moved">{{ t('delivery.queueSaved') }}</span>
            </div>
            <div v-if="queueLoading" class="text-muted pa-2">{{ t('common.loading') }}</div>
            <div v-else-if="!queue.length" class="text-muted pa-2">{{ t('delivery.noCustomers') }}</div>
            <div v-else class="pick-list">
              <label v-for="(c, i) in queue" :key="c.id" class="pick">
                <input v-model="customerIds" type="checkbox" :value="c.id" :disabled="!!c.on_run" />
                <span class="pick-seq">{{ i + 1 }}</span>
                <span class="pick-main">
                  <span class="pick-name"><span class="pick-code">{{ c.code }}</span> {{ c.name }}</span>
                  <span class="cell-sub">{{ [c.village, c.address].filter(Boolean).join(' · ') || '—' }}<template v-if="c.on_run"> · <span class="text-warning">{{ t('delivery.onRun', { no: c.on_run }) }}</span></template></span>
                  <span v-if="c.received_on_date" class="got-badge"><v-icon icon="mdi-check-circle-outline" size="14" />{{ gotText(c.received_on_date) }}</span>
                </span>
                <span class="pick-move">
                  <v-btn icon="mdi-chevron-up" size="small" variant="text" density="comfortable" :disabled="i === 0" :aria-label="t('delivery.moveUp')" @click.prevent="move(i, -1)" />
                  <v-btn icon="mdi-chevron-down" size="small" variant="text" density="comfortable" :disabled="i === queue.length - 1" :aria-label="t('delivery.moveDown')" @click.prevent="move(i, 1)" />
                </span>
              </label>
            </div>
          </template>
        </template>
      </v-card-text>
      <v-card-actions>
        <span class="text-muted count">{{ t('delivery.selected', { n: stopCount }) }}</span>
        <v-spacer />
        <v-btn variant="text" :disabled="saving" @click="close">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :loading="saving" @click="check.submit(save)">{{ t('delivery.newRun') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import { computed, reactive, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { nowLocalInput, todayISO, shortDate, req } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';
import { useAuthStore } from '@/stores/auth';

const props = defineProps({ modelValue: Boolean });
const emit = defineEmits(['update:modelValue', 'saved']);
const { t } = useI18n();
const { smAndDown } = useDisplay();
const toMessage = useApiError();

const vehicles = useLookup('vehicles', '&active=true');
const employees = useLookup('employees', '&active=true');
const lookupsReady = computed(() => !vehicles.loading.value && !employees.loading.value);
const vehicleItems = computed(() => vehicles.items.value.map((v) => ({ ...v, label: v.plate_no || v.name })));
// Only staff ticked "can drive" on the employee form
const driverItems = computed(() => employees.items.value.filter((e) => e.is_driver));
// A truck or driver still on an open run cannot start another (the API refuses too)
const myEmployee = useAuthStore().user?.employee?.id ?? null; // a driver opening their own trip
const busy = ref([]);
const busyProps = (key) => (item) => {
  const run = busy.value.find((b) => b[key] === item.id);
  return run ? { disabled: true, subtitle: t('delivery.onRun', { no: run.run_no }) } : {};
};
// The signed-in driver still has an open run: say so, rather than quietly putting someone else in the driver field
const myBusyRun = computed(() => (myEmployee == null ? null : busy.value.find((b) => b.driver_id === myEmployee) || null));
const pickedTruck = computed(() => vehicleItems.value.find((v) => v.id === form.vehicle_id)?.label ?? '');
const vehicleProps = (v) => ({ ...(v.plate_no && v.name && { subtitle: v.name }), ...busyProps('vehicle_id')(v) });
// The plant's own tanks left at the plant (null when the tanks are not counted on the stock page)
const pool = ref(null);
// Full tanks ready at the plant once they are counted (stock page); before that only the plant's tanks in total
const full = ref(null);
const fmt = (n) => Math.max(0, n).toLocaleString('en-US');
const poolHint = computed(() => {
  if (full.value?.counted) return t('fullTanks.readyHint', { n: fmt(full.value.qty) });
  return pool.value?.owned ? `${t('delivery.atPlant', { n: fmt(pool.value.at_plant) })} · ${t('fullTanks.notCounted')}` : t('delivery.poolNotCounted');
});
const overPlant = computed(() => {
  if (!Number.isInteger(form.qty_loaded)) return '';
  if (full.value?.counted) return form.qty_loaded > full.value.qty ? t('fullTanks.overReady', { n: fmt(full.value.qty), wash: fmt(form.qty_loaded - Math.max(0, full.value.qty)) }) : '';
  return pool.value?.owned && form.qty_loaded > pool.value.at_plant ? t('delivery.overPlant', { n: fmt(pool.value.at_plant) }) : '';
});
const shiftItems = computed(() => ['MORNING', 'EVENING', 'EXTRA'].map((v) => ({ value: v, title: t(`shift.${v}`) })));

const blank = () => ({
  run_date: todayISO(),
  shift: Number(nowLocalInput().slice(11, 13)) < 12 ? 'MORNING' : 'EVENING',
  vehicle_id: null,
  driver_id: null,
  qty_loaded: null,
});
const form = reactive(blank());
const routes = ref([]);
const routesLoaded = ref(false);
// The owner goes down the list by customer code: C2 before C10, whatever the village
const codeOrder = (a, b) => String(a.code ?? '').localeCompare(String(b.code ?? ''), 'en', { numeric: true });
const districtKey = ref(null);
const villageKeys = ref([]);
const queue = ref([]);
const queueLoading = ref(false);
const customerIds = ref([]);
const moved = ref(false);
const carry = ref([]);
const carryIds = ref([]);
const saving = ref(false);
const error = ref('');

// Customers with no village are grouped under the key 'none' so they can still be picked
// Two districts may share a name in different provinces: then the province is shown too
const districtItems = computed(() => routes.value.map((d) => {
  const twin = d.district && routes.value.some((o) => o !== d && o.district === d.district);
  const name = d.district ? (twin ? `${d.district} (${d.province})` : d.district) : t('delivery.noDistrict');
  return { value: d.district_id ?? 'none', title: `${name} · ${t('delivery.people', { n: d.customers })}` };
}));
const district = computed(() => routes.value.find((d) => (d.district_id ?? 'none') === districtKey.value));
const placeOf = (c) => [c.village, c.district].filter(Boolean).join(', ') || '—';

watch(() => props.modelValue, async (open) => {
  if (!open) return;
  Object.assign(form, blank());
  vehicleTouched.value = false;
  lastTruck.value = null;
  if (vehicleItems.value.length === 1) form.vehicle_id = vehicleItems.value[0].id;
  if (driverItems.value.length === 1) form.driver_id = driverItems.value[0].id;
  error.value = '';
  check.reset();
  districtKey.value = null;
  villageKeys.value = [];
  queue.value = [];
  customerIds.value = [];
  moved.value = false;
  routesLoaded.value = false;
  try {
    const [r, c] = await Promise.all([api('/delivery/route-options'), api('/delivery/carryover')]);
    routes.value = r.data;
    busy.value = r.busy || [];
    pool.value = r.tank_pool;
    full.value = r.full;
    for (const key of ['vehicle_id', 'driver_id']) if (busy.value.some((b) => b[key] === form[key])) form[key] = null;
    // Only one truck or one driver free: pick it. A driver opening their own trip is picked first.
    const free = (items, key) => items.filter((x) => !busy.value.some((b) => b[key] === x.id));
    const freeVehicles = free(vehicleItems.value, 'vehicle_id');
    const freeDrivers = free(driverItems.value, 'driver_id');
    if (!form.vehicle_id && freeVehicles.length === 1) form.vehicle_id = freeVehicles[0].id;
    if (!form.driver_id) {
      const me = freeDrivers.find((d) => d.id === myEmployee);
      if (me) form.driver_id = me.id;
      else if (freeDrivers.length === 1) form.driver_id = freeDrivers[0].id;
    }
    carry.value = [...c.data].sort((a, b) => codeOrder(a.customer, b.customer));
    carryIds.value = carry.value.map((s) => s.id);
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    routesLoaded.value = true;
  }
});

watch(vehicleItems, (items) => {
  if (!form.vehicle_id && items.length === 1) form.vehicle_id = items[0].id;
});

watch(districtKey, () => {
  villageKeys.value = district.value ? district.value.villages.map((v) => v.village_id ?? 'none') : [];
});

let seq = 0;
watch(villageKeys, async (keys) => {
  const mine = ++seq;
  if (!keys.length) {
    queue.value = [];
    customerIds.value = [];
    return;
  }
  queueLoading.value = true;
  const params = new URLSearchParams();
  keys.forEach((k) => params.append('village_ids', k));
  params.set('date', form.run_date || todayISO());
  try {
    const res = await api(`/delivery/route-customers?${params}`);
    if (mine !== seq) return;
    queue.value = [...res.data].sort(codeOrder);
    // Who already got water that day starts unticked (a second order is allowed: tick by hand)
    customerIds.value = res.data.filter((c) => !c.on_run && !c.received_on_date).map((c) => c.id);
    moved.value = false;
  } catch (err) {
    if (mine === seq) error.value = toMessage(err);
  } finally {
    if (mine === seq) queueLoading.value = false;
  }
});

// Another day picked after the list loaded: refresh only the "already got water" badges, keep the order and ticks
watch(() => form.run_date, async (day) => {
  if (!queue.value.length || !day) return;
  const params = new URLSearchParams();
  villageKeys.value.forEach((k) => params.append('village_ids', k));
  params.set('date', day);
  try {
    const got = new Map((await api(`/delivery/route-customers?${params}`)).data.map((c) => [c.id, c.received_on_date]));
    queue.value = queue.value.map((c) => ({ ...c, received_on_date: got.get(c.id) ?? null }));
  } catch (err) {
    error.value = toMessage(err);
  }
});
const gotText = (g) => (form.run_date === todayISO()
  ? t('delivery.gotToday', { qty: g.qty, bills: g.bills })
  : t('delivery.gotOn', { date: shortDate(form.run_date), qty: g.qty, bills: g.bills }));

// Swap a customer with the one above or below; for this run only, the next one starts by code again
function move(i, step) {
  const j = i + step;
  if (j < 0 || j >= queue.value.length) return;
  const list = [...queue.value];
  [list[i], list[j]] = [list[j], list[i]];
  queue.value = list;
  moved.value = true;
}

// Ticked customers in queue order, without anyone already coming from the carry-over list
const orderedCustomerIds = computed(() => {
  const carried = new Set(carry.value.filter((s) => carryIds.value.includes(s.id)).map((s) => s.customer_id));
  return queue.value.filter((c) => customerIds.value.includes(c.id) && !carried.has(c.id)).map((c) => c.id);
});
const stopCount = computed(() => carryIds.value.length + orderedCustomerIds.value.length);
// Tanks the ticked stops would take: carried stops their planned/owed tanks, the others their latest bill.
// Houses with no bill yet are counted apart (no guess).
const suggest = computed(() => {
  let qty = 0;
  let unknown = 0;
  for (const s of carry.value) if (carryIds.value.includes(s.id)) { if (s.qty_planned) qty += s.qty_planned; else unknown += 1; }
  for (const id of orderedCustomerIds.value) {
    const c = queue.value.find((x) => x.id === id);
    if (c?.last_qty) qty += c.last_qty; else unknown += 1;
  }
  return qty || unknown ? { qty, unknown } : null;
});

// A driver usually takes the same truck: once the driver is picked, their last run's truck is offered
// (if it is free and still in use) unless a truck was chosen by hand.
const vehicleTouched = ref(false);
const lastTruck = ref(null);
const lastTruckHint = computed(() => (lastTruck.value && form.vehicle_id === lastTruck.value ? t('delivery.lastTruck') : ''));
let truckSeq = 0;
watch(() => form.driver_id, async (id) => {
  lastTruck.value = null;
  if (!id) return;
  const mine = ++truckSeq;
  try {
    const res = await api(`/delivery/runs?driver_id=${id}&limit=1`);
    if (mine !== truckSeq) return;
    const vid = res.data[0]?.vehicle?.id;
    const ok = vid && vehicleItems.value.some((v) => v.id === vid) && !busy.value.some((b) => b.vehicle_id === vid);
    if (!ok) return;
    lastTruck.value = vid;
    if (!vehicleTouched.value) form.vehicle_id = vid;
  } catch {
    // only a convenience: the truck stays as it is
  }
});
const check = useFormCheck(() => ({
  run_date: need(form.run_date),
  shift: need(form.shift),
  vehicle_id: need(form.vehicle_id),
  driver_id: need(form.driver_id),
  qty_loaded: wholeNumber(form.qty_loaded, { min: 0, max: 100000 }) || (full.value?.counted && overPlant.value && { text: overPlant.value }),
}));

async function save() {
  if (saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    const carryOrdered = carry.value.filter((s) => carryIds.value.includes(s.id)).map((s) => s.id);
    const run = await api('/delivery/runs', { method: 'POST', body: { ...form, carry_ids: carryOrdered, customer_ids: orderedCustomerIds.value } });
    emit('saved', run);
    emit('update:modelValue', false);
  } catch (err) {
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
.suggest {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2) var(--sp-3);
  margin: var(--sp-1) 0 var(--sp-3);
  font-size: var(--fs-sm);
}
.got-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  align-self: flex-start;
  margin-top: 2px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  background: rgb(var(--v-theme-warning), 0.12);
  color: rgb(var(--v-theme-warning));
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0 var(--sp-3);
  align-items: start; /* a long hint under one field must not stretch its neighbour */
}
@media (max-width: 700px) {
  .form-grid {
    grid-template-columns: 1fr 1fr;
  }
  /* a full row: half of one cut off "last truck" after the plate */
  .truck-field {
    grid-column: 1 / -1;
  }
}
.hint {
  font-size: var(--fs-xs);
  font-weight: 400;
  color: var(--c-text-muted);
}
.villages {
  margin-bottom: var(--sp-2);
}
.chip-count {
  margin-left: 6px;
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
:deep(.village-on) {
  background: var(--c-primary-soft);
  border-color: var(--c-primary) !important;
  color: var(--c-primary);
}
.queue-head {
  margin: var(--sp-2) 0;
}
.pick-list {
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
}
.truck-pick {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.truck-last {
  margin-left: 6px;
  font-size: var(--fs-xs);
  color: var(--c-primary);
}
.pick {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-2) var(--sp-3);
  border-bottom: 1px solid var(--c-divider);
  cursor: pointer;
  min-height: 48px;
}
.pick:last-child {
  border-bottom: 0;
}
.pick:hover {
  background: var(--c-surface-2);
}
.pick input {
  width: 18px;
  height: 18px;
  accent-color: var(--c-primary);
  flex-shrink: 0;
}
.pick-seq {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--c-surface-2);
  border: 1px solid var(--c-border);
  display: grid;
  place-items: center;
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  font-variant-numeric: tabular-nums;
}
.pick-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}
.pick-move {
  display: flex;
  flex-shrink: 0;
  color: var(--c-text-muted);
}
.queue-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--sp-3);
  flex-wrap: wrap;
}
.moved {
  font-size: var(--fs-xs);
  color: var(--c-primary);
}
.pick-name {
  font-weight: 500;
}
.pick-code {
  color: var(--c-text-muted);
  font-variant-numeric: tabular-nums;
}
.count {
  font-size: var(--fs-sm);
  padding-left: var(--sp-3);
}
</style>
