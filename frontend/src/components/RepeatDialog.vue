<template>
  <!-- The same customer already has a bill (or a payment) that day, or an agent has a bill dated later that month
       which may be one lump covering this day: shown before the new one is saved. A warning, not a block. -->
  <v-dialog v-model="open" max-width="440" persistent>
    <v-card>
      <DialogHeader :title="title" :subtitle="name" icon="mdi-content-duplicate" tone="warning" @close="answer(false)" />
      <v-card-text class="pt-4">
        <div v-for="r in rows" :key="r.no" class="row">
          <span>
            <b class="nobr">{{ r.no }}</b>
            <span class="d-block text-muted">{{ r.sub }}</span>
          </span>
          <span class="num nobr">{{ kip(r.amount) }} {{ t('common.kip') }}</span>
        </div>
        <p v-if="more > 0" class="text-muted mb-0">{{ t('repeat.more', { n: more }) }}</p>
        <p v-if="found.length" class="ask">{{ ask }}</p>
        <template v-if="later.length">
          <p v-if="found.length" class="later-title">{{ t('repeat.laterTitle') }}</p>
          <div v-for="r in laterRows" :key="r.no" class="row">
            <span>
              <b class="nobr">{{ r.date }}</b>
              <span class="d-block text-muted">{{ r.no }}</span>
            </span>
            <span class="num nobr">{{ r.tanks }} {{ t('common.tanks') }}</span>
          </div>
          <p v-if="later.length > MAX" class="text-muted mb-0">{{ t('repeat.more', { n: later.length - MAX }) }}</p>
          <p class="ask">{{ t('repeat.laterAsk', { date: shortDate(day) }) }}</p>
        </template>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="answer(true)">{{ okText }}</v-btn>
        <v-btn color="primary" variant="flat" autofocus @click="answer(false)">{{ t('repeat.back') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { kip, qty, shortDate, shortDateTime } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';

const MAX = 3;
const { t } = useI18n();
const open = ref(false);
const kind = ref('sale');
const day = ref('');
const name = ref('');
const found = ref([]);
const later = ref([]); // an agent's bills dated after this one, same month, most tanks first
let resolve = null;

const title = computed(() => t(!found.value.length ? 'repeat.laterTitle' : kind.value === 'sale' ? 'repeat.saleTitle' : 'repeat.payTitle', { date: shortDate(day.value) }));
const ask = computed(() => t(kind.value === 'sale' ? 'repeat.saleAsk' : 'repeat.payAsk'));
const okText = computed(() => t(!found.value.length ? 'repeat.laterOk' : kind.value === 'sale' ? 'repeat.saleOk' : 'repeat.payOk'));
const more = computed(() => found.value.length - MAX);
const rows = computed(() => found.value.slice(0, MAX).map((r) => (kind.value === 'sale'
  ? { no: r.sale_no, amount: r.grand_total, sub: [r.tanks?.total ? `${qty(r.tanks.total)} ${t('common.tanks')}` : '', t('repeat.savedAt', { at: shortDateTime(r.createdAt) })].filter(Boolean).join(' · ') }
  : { no: r.payment_no, amount: r.amount, sub: `${t(`method.${r.method}`)} · ${t('repeat.savedAt', { at: shortDateTime(r.createdAt) })}` })));

const laterRows = computed(() => later.value.slice(0, MAX).map((s) => ({ no: s.sale_no, date: shortDate(s.sale_date), tanks: qty(s.tanks.total) })));

// The day after `date` up to the end of its month; null on the last day. Months stay apart: free tanks are per month.
function restOfMonth(date) {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const iso = (n) => `${date.slice(0, 8)}${String(n).padStart(2, '0')}`;
  return d < last ? { from: iso(d + 1), to: iso(last) } : null;
}
async function laterBills(customer, date) {
  const range = customer.category === 'AGENT' ? restOfMonth(date) : null;
  if (!range) return [];
  const res = await api(`/sales?customer_id=${customer.id}&date_from=${range.from}&date_to=${range.to}&status=COMPLETED&limit=200`);
  return res.data.filter((s) => s.tanks?.total > 0).sort((a, b) => b.tanks.total - a.tanks.total);
}

// Resolves true when saving may go on: nothing that day, or the person says it is another one.
// A failed look-up is thrown so the form stops: after a lost reply the first save may already be in.
async function check(what, customer, date) {
  if (!customer || customer.code === 'C0000') return true; // walk-in: many different buyers a day
  let res;
  let after = [];
  try {
    res = await api(`/${what === 'sale' ? 'sales' : 'payments'}?customer_id=${customer.id}&date_from=${date}&date_to=${date}&status=${what === 'sale' ? 'COMPLETED' : 'ACTIVE'}&limit=50`);
    if (what === 'sale') after = await laterBills(customer, date);
  } catch (err) {
    if (err.status === 403) return true; // may record but not look up the list
    throw err;
  }
  found.value = what === 'sale' ? res.data.filter((s) => !Number(s.opening_amount)) : res.data;
  later.value = after;
  if (!found.value.length && !after.length) return true;
  kind.value = what;
  day.value = date;
  name.value = customer.name;
  open.value = true;
  return new Promise((r) => { resolve = r; });
}
function answer(yes) {
  open.value = false;
  resolve?.(yes);
  resolve = null;
}
defineExpose({ check });
</script>

<style scoped>
.row {
  display: flex;
  justify-content: space-between;
  gap: var(--sp-3);
  padding: var(--sp-2) 0;
  border-bottom: 1px solid var(--c-border);
}
.ask {
  margin: var(--sp-3) 0 0;
}
.later-title {
  margin: var(--sp-5) 0 0;
  font-weight: 600;
}
</style>
