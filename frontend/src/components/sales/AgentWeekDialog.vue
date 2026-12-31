<template>
  <!-- Agents' refills for a whole week on one page, laid out like the notebook: a row per day, a column per agent.
       Every number typed becomes one ordinary bill dated that day (POST /sales, the same call as the sale form). -->
  <v-dialog :model-value="modelValue" max-width="860" scrollable persistent :fullscreen="xs" @update:model-value="close">
    <v-card>
      <DialogHeader :title="t('week.title')" :subtitle="step === 'edit' ? t('week.sub') : t('week.reviewSub')" :icon="ICON.sale" :disabled="busy" @close="close" />
      <v-card-text class="pt-4">
        <v-alert v-if="error" type="error" density="compact" class="mb-3">{{ error }}</v-alert>
        <v-alert v-if="notice" type="info" variant="tonal" density="compact" class="mb-3">{{ notice }}</v-alert>

        <template v-if="step === 'edit'">
          <div class="week-nav">
            <v-btn icon="mdi-chevron-left" variant="outlined" size="small" :aria-label="t('week.prev')" :disabled="busy || typed.length > 0" @click="move(-7)" />
            <b class="num">{{ shortDate(days[0]) }} – {{ shortDate(days[6]) }}</b>
            <v-btn icon="mdi-chevron-right" variant="outlined" size="small" :aria-label="t('week.next')" :disabled="busy || typed.length > 0 || end >= today" @click="move(7)" />
          </div>
          <p v-if="typed.length" class="text-muted small">{{ t('week.saveFirst') }}</p>

          <p v-if="!agents.length && !customers.loading.value" class="text-muted">{{ t('week.noAgents') }}</p>
          <div v-else class="grid-box">
            <table class="week">
              <thead>
                <tr><th scope="col">{{ t('common.date') }}</th><th v-for="a in agents" :key="a.id" scope="col">{{ a.name }}</th></tr>
              </thead>
              <tbody>
                <tr v-for="(d, r) in days" :key="d">
                  <th scope="row"><span class="num">{{ d.slice(8) }}/{{ d.slice(5, 7) }}</span><small>{{ dayName(d) }}</small></th>
                  <td v-for="(a, c) in agents" :key="a.id">
                    <span v-if="!loaded" class="text-muted">…</span>
                    <span v-else-if="saved[key(a.id, d)]" class="done" :title="t('week.already')"><v-icon icon="mdi-check" size="16" /><b class="num">{{ qty(saved[key(a.id, d)]) }}</b></span>
                    <input
                      v-else
                      :id="`wk-${r}-${c}`" :value="cells[key(a.id, d)] ?? ''" type="text" inputmode="numeric" maxlength="6" autocomplete="off" :disabled="busy"
                      :aria-label="`${a.name} ${shortDate(d)}`" :aria-invalid="!!bad[key(a.id, d)]" :class="{ bad: bad[key(a.id, d)] }"
                      @input="type($event, key(a.id, d))" @keydown.enter.prevent="down(r, c)"
                    >
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr><th scope="row">{{ t('common.total') }}</th><td v-for="a in agents" :key="a.id" class="num">{{ qty(columnSum(a.id)) }}</td></tr>
              </tfoot>
            </table>
          </div>
          <ul v-if="badList.length" class="bad-list"><li v-for="b in badList" :key="b.key">{{ b.text }}</li></ul>
          <p class="text-muted small"><v-icon icon="mdi-check" size="14" class="ok" /> {{ t('week.already') }} · {{ t('week.blank') }}</p>
        </template>

        <template v-else>
          <div v-for="g in review" :key="g.id" class="rev">
            <div class="rev-head"><b>{{ g.name }}</b><span class="num">≈ {{ kip(g.money) }} {{ t('common.kip') }}</span></div>
            <div class="text-muted small">{{ t('week.line', { bills: g.rows.length, tanks: qty(g.tanks) }) }}<template v-if="g.free"> · {{ t('week.free', { n: qty(g.free) }) }}</template></div>
            <div class="days"><span v-for="x in g.rows" :key="x.day" class="num">{{ shortDate(x.day).slice(0, 5) }} · {{ qty(x.qty) }} × {{ kip(x.price) }}</span></div>
            <BonusRateAlert v-if="noRate(g.id)" :agent="g" class="mt-2" @saved="refreshReview" />
            <v-alert v-if="g.later" type="warning" density="compact" class="mt-2">{{ t('week.later', { date: shortDate(g.later.sale_date), n: qty(g.later.tanks.total) }) }}</v-alert>
            <v-alert v-if="g.oldPrice" type="warning" density="compact" class="mt-2">{{ t('sales.priceNotYet', { name: g.name, own: kip(g.oldPrice.price), from: shortDate(g.oldPrice.effective_from) }) }}</v-alert>
            <v-alert v-if="g.noPrice" type="warning" density="compact" class="mt-2">{{ t('risk.noOwnPrice', { name: g.name, used: kip(refill.sale_price) }) }}</v-alert>
            <v-alert v-if="g.many" type="warning" density="compact" class="mt-2">{{ g.many }}</v-alert>
            <v-alert v-if="g.old" type="warning" density="compact" class="mt-2">{{ g.old }}</v-alert>
            <p v-if="g.twoMonths" class="text-muted small mb-0 mt-1">{{ t('week.twoMonths') }}</p>
          </div>
          <p class="text-muted small">{{ t('week.owed') }}</p>
        </template>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <template v-if="step === 'edit'">
          <v-btn variant="text" :disabled="busy" @click="close">{{ t('common.cancel') }}</v-btn>
          <v-btn v-if="!loaded && error" color="primary" variant="flat" :loading="busy" @click="reload">{{ t('common.retry') }}</v-btn>
          <v-btn v-else color="primary" variant="flat" :loading="busy" :disabled="!loaded" @click="toReview">{{ t('week.check') }}</v-btn>
        </template>
        <template v-else>
          <v-btn variant="text" :disabled="busy" @click="step = 'edit'">{{ t('repeat.back') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="busy" @click="save">{{ t('week.save', { n: typed.length }) }}</v-btn>
        </template>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDisplay } from 'vuetify';
import { api } from '@/api/http';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { useLookup } from '@/composables/useLookups';
import { useRisks } from '@/composables/useRisks';
import { bonusCapped } from '@/utils/bonusCapped';
import { LO_DAYS } from '@/utils/date';
import { addDays, kip, qty, shortDate, todayISO } from '@/utils/format';
import { ICON } from '@/utils/icons';
import DialogHeader from '@/components/DialogHeader.vue';
import BonusRateAlert from './BonusRateAlert.vue';

const props = defineProps({ modelValue: Boolean });
const emit = defineEmits(['update:modelValue', 'saved']);
const { t, locale } = useI18n();
const { xs } = useDisplay();
const notify = useNotifyStore();
const toMessage = useApiError();
const customers = useLookup('customers');
const products = useLookup('products');
const { oldDate, manyTanks } = useRisks();
const today = todayISO();
const MAX_QTY = 100000; // the API's own limit

const end = ref(today); // last of the seven days
const step = ref('edit');
const cells = reactive({}); // 'agent:day' -> number typed
const bad = reactive({}); // 'agent:day' -> why it was not saved
const bills = ref([]); // agents' bills from the first day shown to the end of the last one's month
const review = ref([]);
const loaded = ref(false);
const busy = ref(false);
const error = ref('');
const notice = ref('');

const key = (agent, day) => `${agent}:${day}`;
const days = computed(() => Array.from({ length: 7 }, (_, i) => addDays(end.value, i - 6)));
const agents = computed(() => customers.items.value.filter((c) => c.category === 'AGENT').sort((a, b) => a.code.localeCompare(b.code)));
const refill = computed(() => products.items.value.find((p) => p.kind === 'FILL' && p.is_sellable));
const saved = computed(() => {
  const out = {};
  for (const s of bills.value) out[key(s.customer_id, s.sale_date)] = (out[key(s.customer_id, s.sale_date)] || 0) + s.tanks.total;
  return out;
});
const typed = computed(() => Object.entries(cells).filter(([, n]) => n !== '' && n != null)
  .map(([k, n]) => ({ key: k, agent: Number(k.split(':')[0]), day: k.split(':')[1], qty: n }))
  .sort((a, b) => a.day.localeCompare(b.day) || a.agent - b.agent));
const badList = computed(() => Object.entries(bad).map(([k, why]) => {
  const [id, day] = k.split(':');
  return { key: k, text: `${agents.value.find((a) => a.id === Number(id))?.name || ''} ${shortDate(day)}: ${why}` };
}));
const columnSum = (id) => days.value.reduce((s, d) => s + (saved.value[key(id, d)] || Number(cells[key(id, d)]) || 0), 0);

function dayName(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (locale.value === 'lo') return LO_DAYS[d.getUTCDay()].replace('ວັນ', '');
  return new Intl.DateTimeFormat(locale.value === 'th' ? 'th-TH' : 'en-GB', { weekday: 'short', timeZone: 'UTC' }).format(d);
}
function monthEnd(iso) {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

// Whole tanks only: anything but digits never gets into the cell
function type(e, k) {
  const digits = e.target.value.replace(/\D/g, '');
  const n = Number(digits);
  if (digits && n > 0) cells[k] = n;
  else delete cells[k];
  e.target.value = digits;
  if (n > MAX_QTY) bad[k] = t('check.max', { n: qty(MAX_QTY) });
  else delete bad[k];
}
function down(r, c) {
  for (let i = r + 1; i < 7; i += 1) {
    const el = document.getElementById(`wk-${i}-${c}`);
    if (el) return el.focus();
  }
  return undefined;
}

let seq = 0;
async function loadBills() {
  const mine = ++seq;
  const out = [];
  for (let page = 1; ; page += 1) {
    const res = await api(`/sales?channel=AGENT&status=COMPLETED&date_from=${days.value[0]}&date_to=${monthEnd(end.value)}&limit=200&page=${page}`);
    out.push(...res.data);
    if (res.data.length < 200) break;
  }
  if (mine !== seq) return;
  bills.value = out.filter((s) => s.tanks?.total > 0); // opening debts and caps-only bills are not a day's refill
  loaded.value = true;
}
async function reload() {
  loaded.value = false;
  busy.value = true;
  error.value = '';
  try {
    await loadBills();
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    busy.value = false;
  }
}
function move(n) {
  const to = addDays(end.value, n);
  end.value = to > today ? today : to;
  notice.value = '';
  reload();
}
watch(() => props.modelValue, (open) => {
  if (!open) return;
  for (const o of [cells, bad]) Object.keys(o).forEach((k) => delete o[k]);
  end.value = today;
  step.value = 'edit';
  notice.value = '';
  reload();
});

// Reads the bills again: a day that got one meanwhile (another person, or a save whose reply was lost) is taken
// out of what is typed, so it cannot be billed twice. Returns true when nothing changed.
async function stillFree() {
  await loadBills();
  const taken = typed.value.filter((c) => saved.value[c.key]);
  taken.forEach((c) => { delete cells[c.key]; delete bad[c.key]; });
  if (taken.length) notice.value = t('week.taken', { n: taken.length });
  return !taken.length;
}

const saleBody = (c) => ({ sale_date: c.day, shift: 'MORNING', channel: 'AGENT', customer_id: c.agent, discount: 0, items: [{ product_id: refill.value.id, qty: c.qty, gift_qty: 0 }] });

async function toReview() {
  error.value = '';
  notice.value = '';
  if (typed.value.some((c) => c.qty > MAX_QTY)) return;
  if (!typed.value.length) { notice.value = t('week.nothing'); return; }
  if (!refill.value) { error.value = t('week.noProduct'); return; }
  busy.value = true;
  try {
    if (!(await stillFree())) return;
    review.value = await Promise.all(agents.value.filter((a) => typed.value.some((c) => c.agent === a.id)).map(reviewAgent));
    step.value = 'review';
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    busy.value = false;
  }
}

const noRate = (id) => !(agents.value.find((a) => a.id === id)?.bonus_bp > 0);
// a rate set from the review changes the free tanks and the money: work the agent out again
async function refreshReview(id) {
  busy.value = true;
  try {
    const g = await reviewAgent(agents.value.find((a) => a.id === id));
    review.value = review.value.map((x) => (x.id === id ? g : x));
  } catch (err) {
    step.value = 'edit';
    error.value = toMessage(err);
  } finally {
    busy.value = false;
  }
}

// Prices and free tanks come from the server's quote of each day. Each quote knows only the bills already saved, so
// the month's free tanks are handed out here day by day, in the order the bills will be saved.
async function reviewAgent(a) {
  const mine = typed.value.filter((c) => c.agent === a.id);
  const [quotes, prices] = await Promise.all([
    Promise.all(mine.map((c) => api('/sales/quote', { method: 'POST', body: saleBody(c) }))),
    api(`/customers/${a.id}/prices`).then((r) => r.data).catch((err) => { if (err.status === 403) return null; throw err; }),
  ]);
  const many = await manyTanks(a, Math.max(...mine.map((c) => c.qty)));
  const left = {};
  let free = 0;
  let money = 0;
  const rows = mine.map((c, i) => {
    const b = quotes[i].bonus;
    const month = c.day.slice(0, 7);
    left[month] ??= b ? b.entitled_qty - b.used_before : 0;
    const f = Math.min(Math.max(0, left[month]), c.qty);
    left[month] -= f;
    free += f;
    const price = quotes[i].lines[0].unit_price;
    money += (c.qty - f) * price;
    return { day: c.day, qty: c.qty, price };
  });
  const first = (prices || []).filter((p) => p.product_id === refill.value.id).sort((x, y) => x.effective_from.localeCompare(y.effective_from))[0];
  const later = bills.value.filter((s) => s.customer_id === a.id && mine.some((c) => s.sale_date > c.day && s.sale_date.slice(0, 7) === c.day.slice(0, 7)))
    .sort((x, y) => y.tanks.total - x.tanks.total)[0];
  return {
    id: a.id, name: a.name, rows, free, money, later,
    tanks: mine.reduce((s, c) => s + c.qty, 0),
    oldPrice: first && mine.some((c) => c.day < first.effective_from) && Number(first.price) !== Number(refill.value.sale_price) ? first : null,
    noPrice: !!prices && !first, // prices could be read and there is none for refills
    many,
    old: oldDate(mine[0].day),
    twoMonths: a.bonus_bp > 0 && Object.keys(left).length > 1,
  };
}

// One bill per number, oldest day first. A refused one stays in the grid with its reason and the rest go on; when
// the reply is lost the saving stops and the bills are read again before anything else can be saved.
async function save() {
  busy.value = true;
  error.value = '';
  notice.value = '';
  let count = 0;
  let tanks = 0;
  try {
    if (!(await stillFree())) { step.value = 'edit'; return; }
    for (const c of typed.value) {
      try {
        const sale = await api('/sales', { method: 'POST', body: saleBody(c) });
        bonusCapped(sale);
        delete cells[c.key];
        delete bad[c.key];
        count += 1;
        tanks += c.qty;
      } catch (err) {
        if (!err.status || err.status >= 500 || err.status === 401) throw err;
        bad[c.key] = toMessage(err);
      }
    }
    if (typed.value.length) {
      step.value = 'edit';
      error.value = t('week.partly', { ok: count, left: typed.value.length });
      await loadBills();
    } else {
      notify.success(t('week.saved', { n: count, tanks: qty(tanks) }));
      emit('update:modelValue', false);
    }
  } catch (err) {
    step.value = 'edit';
    loaded.value = false; // shows "try again", which reads what was really saved
    error.value = `${toMessage(err)} · ${t('week.lost')}`;
  } finally {
    busy.value = false;
    if (count) emit('saved');
  }
}
watch(loaded, (ok) => {
  if (!ok) return;
  // after a lost reply: days that did get their bill leave the typed ones
  typed.value.filter((c) => saved.value[c.key]).forEach((c) => { delete cells[c.key]; delete bad[c.key]; });
});

function close() {
  if (!busy.value) emit('update:modelValue', false);
}
</script>

<style scoped>
.small {
  font-size: var(--fs-sm);
}
.week-nav {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--sp-3);
  margin-bottom: var(--sp-3);
}
.grid-box {
  overflow-x: auto;
  margin-bottom: var(--sp-3);
}
.week {
  width: 100%;
  border-collapse: collapse;
}
.week th,
.week td {
  padding: var(--sp-1);
  text-align: center;
  border-bottom: 1px solid var(--c-divider);
}
.week td {
  min-width: 80px;
}
.week thead th {
  font-weight: 600;
  line-height: 1.5;
  vertical-align: bottom;
}
/* the day stays in sight when many agents make the table scroll */
.week tr > th:first-child {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--c-surface);
  text-align: left;
  white-space: nowrap;
}
.week th small {
  display: block;
  font-weight: 400;
  color: var(--c-text-muted);
}
.week tfoot th,
.week tfoot td {
  font-weight: 600;
  border-bottom: 0;
  text-align: center;
}
.week input {
  width: 100%;
  height: 44px;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-sm);
  background: var(--c-surface);
  color: var(--c-text);
  font: inherit;
  font-size: var(--fs-lg);
  text-align: center;
}
.week input:focus {
  outline: 2px solid var(--c-primary);
  outline-offset: -1px;
}
.week input.bad {
  border-color: var(--c-error);
  background: var(--c-error-soft);
}
.done {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 44px;
  color: var(--c-success-strong);
}
.ok {
  color: var(--c-success);
}
.bad-list {
  margin: 0 0 var(--sp-3);
  padding-left: var(--sp-5);
  color: var(--c-error-strong);
}
.rev {
  padding: var(--sp-3) 0;
  border-bottom: 1px solid var(--c-border);
}
.rev-head {
  display: flex;
  justify-content: space-between;
  gap: var(--sp-3);
  font-size: var(--fs-lg);
}
.days {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-1) var(--sp-4);
  margin-top: var(--sp-1);
}
.days span {
  white-space: nowrap;
}
</style>
