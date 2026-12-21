<template>
  <div>
    <PageHeader :title="t('nav.payments')" :subtitle="t('payments.subtitle')">
      <v-btn v-if="auth.can('payments.create')" color="primary" variant="flat" prepend-icon="mdi-plus" @click="openForm(null)">{{ t('payments.new') }}</v-btn>
      <ExportButton path="/payments" :filters="list.filters" :name="t('nav.payments')" :columns="exportCols" />
    </PageHeader>

    <v-card>
      <div class="filter-bar">
        <DateField v-model="list.filters.date_from" :label="t('common.from')" density="compact" hide-details />
        <DateField v-model="list.filters.date_to" :label="t('common.to')" density="compact" hide-details />
        <v-autocomplete v-model="list.filters.customer_id" :items="customerItems" item-title="label" item-value="id" :label="t('sales.customer')" density="compact" hide-details clearable class="grow" />
        <v-select v-model="list.filters.money_account_id" :items="accounts.items.value" item-title="name" item-value="id" :label="t('payments.account')" density="compact" hide-details clearable />
        <v-select v-model="list.filters.status" :items="statusItems" :label="t('common.status')" density="compact" hide-details clearable />
      </div>
      <ErrorState v-if="list.error.value" :message="list.error.value" class="ma-4" @retry="list.load()" />
      <div v-if="sum" class="summary-strip" aria-live="polite">
        <span>{{ t('ux.countItems') }}<b>{{ sum.count.toLocaleString('en-US') }}</b></span>
        <span>{{ t('ux.salesTotal') }}<b>{{ kip(sum.total) }}</b></span>
        <span>{{ t('method.CASH') }}<b>{{ kip(sum.cash) }}</b></span>
        <span>{{ t('method.TRANSFER') }}<b>{{ kip(sum.transfer) }}</b></span>
        <span v-if="sum.voided" class="text-muted">{{ t('ux.voidedItems', { n: sum.voided }) }}</span>
      </div>

      <v-data-table-server
        v-model:page="list.page.value"
        :items-per-page="list.limit"
        :items-per-page-options="[list.limit]"
        :headers="headers"
        :items="list.rows.value"
        :items-length="list.total.value"
        :loading="list.loading.value"
        class="row-click row-open compact-cards headline-cards"
        density="comfortable"
        v-key-rows
        @click:row="(_, { item }) => (openId = item.id)"
      >
        <template #item.paid_at="{ item }">
          <div>{{ shortDateTime(item.paid_at) }}</div>
          <div class="text-muted sub">{{ item.payment_no }}</div>
        </template>
        <template #item.customer="{ item }">{{ item.customer.name }}</template>
        <template #item.account="{ item }">
          <div>{{ item.account.name }}</div>
          <div class="text-muted sub">{{ t(`method.${item.method}`) }}</div>
        </template>
        <template #item.tank_count="{ item }"><span class="num">{{ tanksOf(item) }}</span></template>
        <!-- Only a void payment has a status worth showing: it sits beside the struck-out amount, no column of its own -->
        <template #item.amount="{ item }"><StatusChip v-if="item.status === 'VOID'" value="VOID" class="mr-2" /><span class="num" :class="{ struck: item.status === 'VOID' }">{{ kip(item.amount) }}</span></template>
        <template #no-data>
          <EmptyState icon="mdi-cash-check" :title="t('payments.emptyTitle')" :body="t('payments.emptyBody')" />
        </template>
      </v-data-table-server>
    </v-card>

    <PaymentFormDialog v-model="formOpen" :customer-id="formCustomer" :sale-id="formSale" @saved="onSaved" />

    <v-dialog :model-value="!!openId" max-width="620" @update:model-value="!$event && (openId = null)">
      <v-card v-if="detail">
        <DialogHeader :title="detail.payment_no" :icon="ICON.payment" @close="openId = null"><StatusChip :value="detail.status" /></DialogHeader>
        <v-card-text>
          <dl class="kv">
            <dt>{{ t('sales.customer') }}</dt><dd>{{ detail.customer.code }} · {{ detail.customer.name }}</dd>
            <dt>{{ t('payments.paidAt') }}</dt><dd>{{ shortDateTime(detail.paid_at) }}</dd>
            <dt>{{ t('common.amount') }}</dt><dd class="num-left">{{ kip(detail.amount) }} {{ t('common.kip') }}<span v-if="tanksOf(detail)"> · {{ tanksOf(detail) }} {{ t('common.tanks') }}</span></dd>
            <dt>{{ t('payments.account') }}</dt><dd>{{ detail.account.name }} · {{ t(`method.${detail.method}`) }}</dd>
            <template v-if="detail.transfer_ref"><dt>{{ t('payments.transferRef') }}</dt><dd>{{ detail.transfer_ref }}</dd></template>
            <template v-if="detail.note"><dt>{{ t('common.note') }}</dt><dd>{{ detail.note }}</dd></template>
            <template v-if="detail.status === 'VOID'"><dt>{{ t('void.reason') }}</dt><dd class="text-error">{{ detail.void_reason }}</dd></template>
          </dl>
          <div class="section-title">{{ t('payments.allocatedTo') }}</div>
          <!-- The bill total and what it still owes now, so a part payment is not read as the bill amount -->
          <v-table density="compact" class="alloc">
            <thead>
              <tr>
                <th>{{ t('payments.bill') }}</th>
                <th class="num wide-only">{{ t('payments.billTotal') }}</th>
                <th v-if="allocTanks" class="num">{{ t('common.tanks') }}</th>
                <th class="num">{{ t('payments.thisPayment') }}</th>
                <th class="num wide-only">{{ t('payments.owingNow') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in detail.allocations" :key="a.id">
                <td class="nowrap">
                  {{ a.sale.sale_no }}<span class="cell-sub d-block">{{ shortDate(a.sale.sale_date) }}</span>
                  <span class="cell-sub d-block narrow-only">{{ t('payments.billTotal') }} {{ kip(a.sale.grand_total) }} · <span :class="a.sale.balance_due ? 'text-error' : 'text-success'">{{ a.sale.balance_due ? `${t('payments.owingNow')} ${kip(a.sale.balance_due)}` : t('payments.paidUp') }}</span></span>
                </td>
                <td class="num wide-only">{{ kip(a.sale.grand_total) }}</td>
                <td v-if="allocTanks" class="num">{{ a.tanks_x100 ? tanksText(a.tanks_x100) : '' }}</td>
                <td class="num strong">{{ kip(a.amount) }}</td>
                <td class="num wide-only" :class="a.sale.balance_due ? 'text-error' : 'text-success'">{{ a.sale.balance_due ? kip(a.sale.balance_due) : t('payments.paidUp') }}</td>
              </tr>
            </tbody>
          </v-table>
        </v-card-text>
        <v-card-actions v-if="detail.status === 'ACTIVE' && auth.can('payments.void')">
          <v-btn color="error" variant="text" prepend-icon="mdi-cancel" @click="voidOpen = true">{{ t('payments.void') }}</v-btn>
        </v-card-actions>
      </v-card>
      <v-card v-else><v-card-text><v-alert v-if="detailError" type="error" density="compact">{{ detailError }}</v-alert><v-skeleton-loader v-else type="article" /></v-card-text></v-card>
    </v-dialog>
    <VoidDialog v-model="voidOpen" :title="t('payments.voidTitle', { no: detail?.payment_no })" :action="doVoid" @done="onVoided" />
  </div>
</template>

<script setup>
import { mobileKeep } from '@/utils/mobileCards';
import { useRoute, useRouter } from 'vue-router';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useListSum } from '@/composables/useListSum';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import PageHeader from '@/components/PageHeader.vue';
import ExportButton from '@/components/ExportButton.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import PaymentFormDialog from '@/components/payments/PaymentFormDialog.vue';
import { addDays, kip, qty, shortDate, shortDateTime, todayISO, customerLabel, dayFromQuery } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import DateField from '@/components/DateField.vue';

const { t } = useI18n();
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const customers = useLookup('customers');
const accounts = useLookup('money-accounts');

const today = todayISO();
// Opened from a dashboard card: show that one day
const route = useRoute();
const router = useRouter();
const linkDay = dayFromQuery(route.query.date);
const list = useList('/payments', { date_from: linkDay || addDays(today, -6), date_to: linkDay || today, customer_id: null, money_account_id: null, status: null });

// Strip above the table: every payment the filters match, split cash / transfer (void ones not counted)
const sum = useListSum(list, '/payments', (rows) => {
  const live = rows.filter((r) => r.status !== 'VOID');
  const by = (m) => live.filter((r) => r.method === m).reduce((a, r) => a + Number(r.amount), 0);
  return { count: live.length, total: live.reduce((a, r) => a + Number(r.amount), 0), cash: by('CASH'), transfer: by('TRANSFER'), voided: rows.length - live.length };
});
onMounted(list.load);

const formOpen = ref(false);
const formCustomer = ref(null);
const formSale = ref(null); // ?sale=<id>: opened from that unpaid bill
function openForm(customerId, saleId = null) {
  formCustomer.value = customerId;
  formSale.value = saleId;
  formOpen.value = true;
}
// ?customer=<id> (ຮັບເງິນ from a debt on the dashboard, receivables or customers) opens the form on that customer,
// then leaves the address clean. ?back=<path> sends the user back where they came from once the form closes.
const backTo = ref(null);
watch(() => route.query.customer, (v) => {
  const id = Number(v);
  if (!Number.isInteger(id) || id <= 0) return;
  const back = route.query.back;
  if (auth.can('payments.create')) {
    const sale = Number(route.query.sale);
    openForm(id, Number.isInteger(sale) && sale > 0 ? sale : null);
    backTo.value = typeof back === 'string' && /^\/(?![/\\])/.test(back) ? back : null; // same-app paths only
  }
  const { customer: _, back: __, sale: ___, ...rest } = route.query;
  router.replace({ query: rest });
}, { immediate: true });
watch(formOpen, (open) => {
  if (open || !backTo.value) return;
  const to = backTo.value;
  backTo.value = null;
  router.push(to);
});
const openId = ref(null);
const detail = ref(null);
const detailError = ref('');
const voidOpen = ref(false);

const customerItems = computed(() => customers.items.value.map((c) => ({ ...c, label: customerLabel(c) })));
const statusItems = computed(() => ['ACTIVE', 'VOID'].map((v) => ({ value: v, title: t(`status.${v}`) })));
// Tanks a payment paid for: the count typed when paid by tanks, otherwise worked out from the bills it went to
// (API bill_tanks_x100, read only). Whole tanks as they are; a part of a bill as about one decimal.
const tanksText = (x100) => (x100 % 100 === 0 ? qty(x100 / 100) : `≈${(x100 / 100).toFixed(1)}`);
const tanksOf = (p) => (p.tank_count ? qty(p.tank_count) : p.bill_tanks_x100 ? tanksText(p.bill_tanks_x100) : '');
const allocTanks = computed(() => !!detail.value?.allocations?.some((a) => a.tanks_x100));
const exportCols = computed(() => [
  { title: t('payments.paidAt'), value: (r) => shortDateTime(r.paid_at) },
  { title: 'No.', value: (r) => r.payment_no },
  { title: t('sales.customer'), value: (r) => r.customer?.name },
  { title: t('payments.account'), value: (r) => r.account?.name },
  { title: t('payments.method'), value: (r) => t(`method.${r.method}`) },
  { title: t('common.tanks'), value: (r) => r.tank_count || (r.bill_tanks_x100 ? Math.round(r.bill_tanks_x100) / 100 : null) },
  { title: t('common.amount'), value: (r) => r.amount },
  { title: t('common.status'), value: (r) => t(`status.${r.status}`) },
]);
const headers = computed(() => mobileKeep([
  { title: t('payments.paidAt'), key: 'paid_at', sortable: false },
  { title: t('sales.customer'), key: 'customer', sortable: false },
  { title: t('payments.account'), key: 'account', sortable: false },
  { title: t('common.tanks'), key: 'tank_count', align: 'end', sortable: false },
  { title: t('common.amount'), key: 'amount', align: 'end', sortable: false },
], ['customer', 'paid_at', 'amount'], { amount: 'amount' }));

watch(openId, async (id) => {
  detail.value = null;
  detailError.value = '';
  if (!id) return;
  try {
    detail.value = await api(`/payments/${id}`);
  } catch (err) {
    detailError.value = toMessage(err);
  }
});

const doVoid = (reason) => api(`/payments/${openId.value}/void`, { method: 'POST', body: { reason } });
function onVoided(updated) {
  detail.value = updated;
  notify.success(t('payments.voided'));
  list.load();
}
function onSaved(p) {
  notify.success(t('payments.saved', { no: p.payment_no, amount: kip(p.amount) }));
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
.alloc .nowrap {
  white-space: nowrap;
}
.alloc .narrow-only {
  display: none;
  white-space: normal;
}
@media (max-width: 599px) {
  .alloc .wide-only {
    display: none;
  }
  .alloc .narrow-only {
    display: block;
  }
}
</style>
