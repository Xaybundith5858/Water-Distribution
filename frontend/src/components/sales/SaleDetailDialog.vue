<template>
  <v-dialog :model-value="!!saleId" max-width="760" scrollable @update:model-value="!$event && $emit('close')">
    <v-card>
      <DialogHeader :title="sale ? sale.sale_no : t('common.loading')" :icon="ICON.sale" @close="$emit('close')">
        <StatusChip v-if="sale" :value="sale.status" />
        <StatusChip v-if="sale && sale.status !== 'VOID'" :value="sale.payment_status" />
      </DialogHeader>
      <v-card-text>
        <v-alert v-if="error" type="error" density="compact">{{ error }}</v-alert>
        <v-skeleton-loader v-else-if="!sale" type="article" />
        <template v-else>
          <dl class="kv">
            <dt>{{ t('sales.customer') }}</dt><dd>{{ sale.customer.code }} · {{ sale.customer.name }}</dd>
            <dt>{{ t('common.date') }}</dt><dd v-if="sale.opening_amount">{{ shortDate(sale.sale_date) }} · {{ t('opening.title') }}</dd>
            <dd v-else>{{ shortDate(sale.sale_date) }} · {{ t(`shift.${sale.shift}`) }} · {{ t(`channel.${sale.channel}`) }}</dd>
            <dt>{{ t('common.recordedBy') }}</dt><dd>{{ sale.creator?.username }} · {{ shortDateTime(sale.createdAt) }}</dd>
            <!-- the plant's tanks this bill sent out and took back, as the printed slip says -->
            <template v-if="sale.status !== 'VOID' && (sale.tanks?.out || sale.tanks?.returned)"><dt>{{ t('ux.slipTanks') }}</dt><dd>{{ t('ux.slipTankMove', { out: qty(sale.tanks.out), back: qty(sale.tanks.returned) }) }}</dd></template>
            <template v-if="sale.note"><dt>{{ t('common.note') }}</dt><dd>{{ sale.note }}</dd></template>
            <template v-if="sale.status === 'VOID'"><dt>{{ t('void.reason') }}</dt><dd class="text-error">{{ sale.void_reason }}</dd></template>
          </dl>

          <v-table v-if="sale.items.length" density="compact" class="mt-4 wide-only">
            <thead>
              <tr>
                <th>{{ t('sales.product') }}</th>
                <th class="num">{{ t('sales.qty') }}</th>
                <th v-if="hasFree" class="num">{{ t('sales.free') }}</th>
                <th class="num">{{ t('sales.unitPrice') }}</th>
                <th class="num">{{ t('common.amount') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="it in sale.items" :key="it.id">
                <td>
                  {{ it.product.name }}
                  <v-chip v-if="it.free_reason" size="x-small" label variant="tonal" :color="it.free_reason === 'BONUS' ? 'primary' : 'success'" class="ml-1">{{ t(`sales.reason.${it.free_reason}`) }}</v-chip>
                </td>
                <td class="num">{{ qty(it.qty_total) }}</td>
                <td v-if="hasFree" class="num">{{ it.qty_free ? qty(it.qty_free) : '' }}</td>
                <td class="num">{{ kip(it.unit_price) }}</td>
                <td class="num">{{ kip(it.line_total) }}</td>
              </tr>
            </tbody>
          </v-table>
          <!-- on a phone each line is two short rows: name, then qty × price = amount (no sideways scroll) -->
          <ul v-if="sale.items.length" class="phone-lines mt-4">
            <li v-for="it in sale.items" :key="it.id">
              <div class="pl-name">
                {{ it.product.name }}
                <v-chip v-if="it.free_reason" size="x-small" label variant="tonal" :color="it.free_reason === 'BONUS' ? 'primary' : 'success'" class="ml-1">{{ t(`sales.reason.${it.free_reason}`) }}</v-chip>
              </div>
              <div class="pl-row">
                <span class="text-muted num">{{ qty(it.qty_total) }} × {{ kip(it.unit_price) }}<template v-if="it.qty_free"> · {{ t('sales.free') }} {{ qty(it.qty_free) }}</template></span>
                <b class="num">{{ kip(it.line_total) }}</b>
              </div>
            </li>
          </ul>

          <dl class="kv totals-kv">
            <template v-if="sale.opening_amount"><dt>{{ t('opening.title') }}</dt><dd class="num">{{ kip(sale.opening_amount) }}</dd></template>
            <template v-if="sale.discount"><dt>{{ t('sales.discount') }}</dt><dd class="num">-{{ kip(sale.discount) }}</dd></template>
            <dt>{{ t('sales.grandTotal') }}</dt><dd class="num strong">{{ kip(sale.grand_total) }}</dd>
            <dt>{{ t('sales.paid') }}</dt><dd class="num">{{ kip(sale.paid_amount) }}</dd>
            <dt>{{ t('sales.balance') }}</dt><dd class="num" :class="{ 'text-error': sale.balance_due > 0 && sale.status !== 'VOID' }">{{ kip(sale.balance_due) }}</dd>
          </dl>

          <template v-if="sale.allocations.length">
            <div class="section-title">{{ t('sales.payments') }}</div>
            <v-table density="compact" class="wide-only">
              <tbody>
                <tr v-for="a in sale.allocations" :key="a.id" :class="{ voided: a.Payment.status === 'VOID' }">
                  <td>{{ a.Payment.payment_no }}</td>
                  <td>{{ shortDateTime(a.Payment.paid_at) }}</td>
                  <td>{{ t(`method.${a.Payment.method}`) }}</td>
                  <td class="num">{{ kip(a.amount) }}</td>
                  <td><StatusChip :value="a.Payment.status" /></td>
                </tr>
              </tbody>
            </v-table>
            <ul class="phone-lines">
              <li v-for="a in sale.allocations" :key="a.id" :class="{ voided: a.Payment.status === 'VOID' }">
                <div class="pl-row">
                  <span>{{ a.Payment.payment_no }}</span>
                  <b class="num">{{ kip(a.amount) }}</b>
                </div>
                <div class="pl-row text-muted">
                  <span>{{ shortDateTime(a.Payment.paid_at) }} · {{ t(`method.${a.Payment.method}`) }}</span>
                  <StatusChip v-if="a.Payment.status !== 'ACTIVE'" :value="a.Payment.status" />
                </div>
              </li>
            </ul>
          </template>
        </template>
      </v-card-text>
      <v-card-actions v-if="sale">
        <template v-if="sale.status !== 'VOID' && auth.can('sales.void')">
          <v-btn color="error" variant="text" prepend-icon="mdi-cancel" :disabled="sale.paid_amount > 0" @click="voidOpen = true">{{ t('sales.void') }}</v-btn>
          <span v-if="sale.paid_amount > 0" class="text-muted void-hint">{{ t('sales.voidNeedsPaymentVoid') }}</span>
        </template>
        <v-spacer />
        <v-btn variant="text" prepend-icon="mdi-printer-outline" :href="printHref" target="_blank">{{ t('reports.print') }}</v-btn>
        <!-- An unpaid bill leads straight to taking the money (payment form opens on this customer) -->
        <v-btn v-if="canReceive" color="primary" variant="flat" prepend-icon="mdi-cash-check" @click="receive">{{ t('payments.new') }}</v-btn>
      </v-card-actions>
    </v-card>
    <VoidDialog v-model="voidOpen" :title="t('sales.voidTitle', { no: sale?.sale_no })" :action="doVoid" @done="onVoided" />
  </v-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import { bonusCapped } from '@/utils/bonusCapped';
import { kip, qty, shortDate, shortDateTime } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';

const props = defineProps({ saleId: { type: [Number, String], default: null } });
const emit = defineEmits(['close', 'changed']);
const { t } = useI18n();
const auth = useAuthStore();
const router = useRouter();
const notify = useNotifyStore();
const toMessage = useApiError();
const sale = ref(null);
// the free column only when a line gave tanks free (most bills have none)
const hasFree = computed(() => !!sale.value?.items.some((it) => it.qty_free));
const error = ref('');
const voidOpen = ref(false);

watch(() => props.saleId, async (id) => {
  sale.value = null;
  error.value = '';
  if (!id) return;
  try {
    sale.value = await api(`/sales/${id}`);
  } catch (err) {
    error.value = toMessage(err);
  }
}, { immediate: true });

const canReceive = computed(() => sale.value && sale.value.status !== 'VOID' && Number(sale.value.balance_due) > 0 && auth.can('payments.create'));
function receive() {
  const customer = sale.value.customer_id ?? sale.value.customer?.id;
  emit('close');
  router.push({ name: 'payments', query: { customer, sale: sale.value.id, back: router.currentRoute.value.fullPath } });
}
const printHref = computed(() => router.resolve({ name: 'print-sale', params: { id: props.saleId } }).href);

const doVoid = (reason) => api(`/sales/${props.saleId}/void`, { method: 'POST', body: { reason } });

function onVoided(updated) {
  sale.value = updated;
  notify.success(t('sales.voided'));
  bonusCapped(updated);
  emit('changed');
}
</script>

<style scoped>
.phone-lines {
  display: none;
  list-style: none;
  padding: 0;
  margin: 0;
}
.phone-lines li {
  padding: var(--sp-2) 0;
  border-bottom: 1px solid var(--c-border);
}
.phone-lines li.voided {
  opacity: 0.6;
}
.pl-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--sp-2);
}
@media (max-width: 599px) {
  .wide-only {
    display: none;
  }
  .phone-lines {
    display: block;
  }
}
.totals-kv {
  margin: var(--sp-3) 0 0 auto;
  width: max-content;
}
.strong {
  font-weight: 600;
  color: var(--c-navy);
}
.voided td {
  color: var(--c-text-muted);
  text-decoration: line-through;
}
.void-hint {
  font-size: var(--fs-xs);
}
</style>
