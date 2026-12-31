<template>
  <div class="print-page">
    <div class="toolbar no-print">
      <v-btn variant="text" prepend-icon="mdi-arrow-left" @click="back">{{ t('print.back') }}</v-btn>
      <v-btn color="primary" variant="flat" prepend-icon="mdi-printer-outline" :disabled="!sale" @click="print">{{ t('print.again') }}</v-btn>
    </div>

    <v-alert v-if="error" type="error" density="compact" class="no-print slip-error">{{ error }}</v-alert>

    <!-- 80mm thermal paper: about 72mm printable, monospace-free so Lao renders with Phetsarath OT -->
    <article v-if="sale" class="slip">
      <header class="center">
        <h1 class="shop">{{ company?.name }}</h1>
        <div v-if="company?.address">{{ company.address }}</div>
        <div v-if="company?.phone">{{ phoneText(company.phone) }}</div>
      </header>
      <div class="rule" />
      <div class="center strong">{{ t('print.receipt') }} {{ sale.sale_no }}</div>
      <div v-if="sale.status === 'VOID'" class="center void">{{ t('print.voided') }}</div>
      <div class="row"><span>{{ t('print.date') }}</span><span>{{ shortDate(sale.sale_date) }} · {{ t(`shift.${sale.shift}`) }}</span></div>
      <div class="row"><span>{{ t('print.customer') }}</span><span>{{ sale.customer.name }}</span></div>
      <div class="rule" />

      <div v-for="it in sale.items" :key="it.id" class="item">
        <div>{{ it.product.name }}<template v-if="it.free_reason"> ({{ t(`sales.reason.${it.free_reason}`) }})</template></div>
        <div class="row">
          <span>{{ qty(it.qty_total) }} × {{ kip(it.unit_price) }}</span>
          <span>{{ it.line_total ? kip(it.line_total) : '0' }}</span>
        </div>
      </div>
      <div class="rule" />

      <div v-if="sale.discount" class="row"><span>{{ t('sales.discount') }}</span><span>-{{ kip(sale.discount) }}</span></div>
      <!-- the grand total includes the tank deposit: shown apart so the customer sees what is a deposit -->
      <div v-if="sale.deposit_amount" class="row"><span>{{ t('ux.slipDeposit') }}</span><span>{{ kip(sale.deposit_amount) }}</span></div>
      <div class="row total"><span>{{ t('sales.grandTotal') }}</span><span>{{ kip(sale.grand_total) }} {{ t('common.kip') }}</span></div>
      <div class="row"><span>{{ t('sales.paid') }}<template v-if="paidBy"> ({{ paidBy }})</template></span><span>{{ kip(sale.paid_amount) }}</span></div>
      <!-- what is still owed stands out when there is any -->
      <div class="row" :class="{ owe: sale.balance_due > 0 }"><span>{{ t('sales.balance') }}</span><span>{{ kip(sale.balance_due) }}</span></div>
      <!-- the plant's tanks: what this bill sent and took back, and what the customer holds now -->
      <template v-if="sale.status !== 'VOID' && (sale.tanks?.out || sale.tanks?.returned)">
        <div class="row"><span>{{ t('ux.slipTanks') }}</span><span>{{ t('ux.slipTankMove', { out: qty(sale.tanks.out), back: qty(sale.tanks.returned) }) }}</span></div>
        <div class="row"><span>{{ t('ux.slipTanksHeld') }}</span><span>{{ qty(sale.customer.tanks_held) }} {{ t('common.tanks') }}</span></div>
      </template>
      <!-- an agent's own tanks still left at the plant (now), so they know what they can take next time -->
      <div v-if="sale.status !== 'VOID' && sale.customer.category === 'AGENT' && sale.customer.tanks_stored != null && !(simple.on && sale.customer.tanks_stored < 0)" class="row"><span>{{ t('ux.slipStored') }}</span><span>{{ qty(sale.customer.tanks_stored) }} {{ t('common.tanks') }}</span></div>
      <div v-if="sale.customer.balance_due > sale.balance_due" class="row"><span>{{ t('print.owingAfter', { date: shortDate(todayISO()) }) }}</span><span>{{ kip(sale.customer.balance_due) }}</span></div>
      <div class="rule" />

      <div class="row small"><span>{{ t('print.cashier') }}</span><span>{{ sale.creator?.username }} · {{ shortDateTime(sale.createdAt) }}</span></div>
      <footer class="center">
        <div>{{ company?.receipt_footer || t('print.thanks') }}</div>
      </footer>
    </article>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useSimpleStore } from '@/stores/simple';
import { useApiError } from '@/composables/useApiError';
import { kip, phoneText, qty, shortDate, shortDateTime, todayISO } from '@/utils/format';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const toMessage = useApiError();
const sale = ref(null);
const company = ref(null);
const error = ref('');

// How the bill was paid (cash, transfer or both), from its live payments
const paidBy = computed(() => {
  const methods = [...new Set((sale.value?.allocations || []).filter((a) => a.Payment?.status !== 'VOID').map((a) => a.Payment?.method).filter(Boolean))];
  return methods.map((m) => t(`method.${m}`)).join(' + ');
});

const simple = useSimpleStore(); // no negative agent tanks on a slip
const print = () => window.print();

function back() {
  if (window.history.length > 1) router.back();
  else router.push({ name: 'sales' });
}

onMounted(async () => {
  try {
    [sale.value, company.value] = await Promise.all([api(`/sales/${route.params.id}`), api('/company')]);
  } catch (err) {
    error.value = toMessage(err);
    return;
  }
  // ?preview=1 shows the slip without opening the print dialog
  if (route.query.preview !== '1') {
    await nextTick();
    print();
  }
});
</script>

<style scoped>
.print-page {
  min-height: 100vh;
  background: var(--c-bg);
  padding: var(--sp-4);
}
.toolbar {
  display: flex;
  justify-content: space-between;
  max-width: 80mm;
  margin: 0 auto var(--sp-3);
}
.slip-error {
  max-width: 80mm;
  margin: 0 auto;
}
.slip {
  width: 80mm;
  margin: 0 auto;
  padding: 4mm;
  background: #fff;
  color: #000;
  font-size: 12px;
  line-height: 1.6;
  border: 1px solid var(--c-border);
}
.center {
  text-align: center;
}
.shop {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.6;
}
.strong {
  font-weight: 700;
}
.void {
  font-weight: 700;
  border: 1px solid #000;
  margin: 2mm 0;
}
.rule {
  border-top: 1px dashed #000;
  margin: 2mm 0;
}
.row {
  display: flex;
  justify-content: space-between;
  gap: 2mm;
}
.row span:last-child {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.item + .item {
  margin-top: 1mm;
}
.total {
  font-size: 14px;
  font-weight: 700;
}
.owe {
  font-weight: 700;
}
.small {
  font-size: 12px; /* was 10px: too small to read on thermal paper */
}
footer {
  margin-top: 3mm;
}
/* a named page: this style stays loaded after leaving the bill, so an unnamed @page would turn later
   report printouts into 80mm slips too; only the bill itself uses the slip page */
@page slip {
  size: 80mm auto;
  margin: 0;
  /* no page number on a bill (app.css puts one on every other print) */
  @bottom-right {
    content: none;
  }
}
@media print {
  .print-page {
    page: slip;
    padding: 0;
    background: #fff;
  }
  .slip {
    border: none;
    width: 72mm;
    padding: 0 2mm;
  }
}
</style>
