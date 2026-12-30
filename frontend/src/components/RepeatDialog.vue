<template>
  <!-- The same customer already has a bill (or a payment) that day: shown before a second one is saved. A warning, not a block. -->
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
        <p class="ask">{{ ask }}</p>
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
let resolve = null;

const title = computed(() => t(kind.value === 'sale' ? 'repeat.saleTitle' : 'repeat.payTitle', { date: shortDate(day.value) }));
const ask = computed(() => t(kind.value === 'sale' ? 'repeat.saleAsk' : 'repeat.payAsk'));
const okText = computed(() => t(kind.value === 'sale' ? 'repeat.saleOk' : 'repeat.payOk'));
const more = computed(() => found.value.length - MAX);
const rows = computed(() => found.value.slice(0, MAX).map((r) => (kind.value === 'sale'
  ? { no: r.sale_no, amount: r.grand_total, sub: [r.tanks?.total ? `${qty(r.tanks.total)} ${t('common.tanks')}` : '', t('repeat.savedAt', { at: shortDateTime(r.createdAt) })].filter(Boolean).join(' · ') }
  : { no: r.payment_no, amount: r.amount, sub: `${t(`method.${r.method}`)} · ${t('repeat.savedAt', { at: shortDateTime(r.createdAt) })}` })));

// Resolves true when saving may go on: nothing that day, or the person says it is another one.
// A failed look-up is thrown so the form stops: after a lost reply the first save may already be in.
async function check(what, customer, date) {
  if (!customer || customer.code === 'C0000') return true; // walk-in: many different buyers a day
  let res;
  try {
    res = await api(`/${what === 'sale' ? 'sales' : 'payments'}?customer_id=${customer.id}&date_from=${date}&date_to=${date}&status=${what === 'sale' ? 'COMPLETED' : 'ACTIVE'}&limit=50`);
  } catch (err) {
    if (err.status === 403) return true; // may record but not look up the list
    throw err;
  }
  found.value = what === 'sale' ? res.data.filter((s) => !Number(s.opening_amount)) : res.data;
  if (!found.value.length) return true;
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
</style>
