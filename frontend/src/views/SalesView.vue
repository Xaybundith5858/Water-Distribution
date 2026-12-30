<template>
  <div>
    <PageHeader :title="t('nav.sales')" :subtitle="t('sales.subtitle')">
      <v-btn v-if="auth.can('sales.create')" color="primary" variant="flat" prepend-icon="mdi-plus" :title="t('ux.shortcutNew')" @click="formCustomer = null; formResume = false; formOpen = true">{{ t('sales.new') }}<kbd class="kbd-hint">N</kbd></v-btn>
      <v-btn v-if="auth.can('settings.manage')" variant="text" prepend-icon="mdi-book-clock-outline" @click="openingOpen = true">{{ t('opening.title') }}</v-btn>
      <ExportButton path="/sales" :filters="list.filters" :name="t('nav.sales')" :columns="exportCols" />
    </PageHeader>

    <v-card>
      <AppTabs v-model="tab" :label="t('nav.sales')" :items="[{ value: 'list', title: t('sales.tabList') }, { value: 'bonus', title: t('sales.tabBonus') }]" />
      <v-divider />

      <template v-if="tab === 'list'">
        <div class="filter-bar">
          <DateField v-model="list.filters.date_from" :label="t('common.from')" density="compact" hide-details />
          <DateField v-model="list.filters.date_to" :label="t('common.to')" density="compact" hide-details />
          <v-autocomplete v-model="list.filters.customer_id" :items="customerItems" item-title="label" item-value="id" :label="t('sales.customer')" density="compact" hide-details clearable class="grow" />
          <v-select v-model="list.filters.channel" :items="channelItems" :label="t('sales.channel')" density="compact" hide-details clearable />
          <v-select v-model="list.filters.payment_status" :items="payStatusItems" :label="t('sales.paymentStatus')" density="compact" hide-details clearable />
        </div>
        <ErrorState v-if="list.error.value" :message="list.error.value" class="ma-4" @retry="list.load()" />
        <div v-if="sum" class="summary-strip" aria-live="polite">
          <span>{{ t('ux.salesBills') }}<b>{{ sum.bills.toLocaleString('en-US') }}</b></span>
          <span>{{ t('ux.salesTanks') }}<b>{{ qty(sum.tanks) }}</b></span>
          <span>{{ t('ux.salesTotal') }}<b>{{ kip(sum.total) }}</b></span>
          <span>{{ t('ux.salesOwed') }}<b :class="{ 'text-error': sum.owed > 0 }">{{ kip(sum.owed) }}</b></span>
          <span v-if="sum.voided" class="text-muted">{{ t('ux.salesVoided', { n: sum.voided }) }}</span>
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
          <template #item.sale_date="{ item }">
            <div>{{ shortDate(item.sale_date) }}</div>
            <!-- newest entry first: the time shows why a morning bill can sit above an evening one -->
            <div class="text-muted sub">{{ t(`shift.${item.shift}`) }}<template v-if="typedAt(item)"> · {{ typedAt(item) }}</template></div>
          </template>
          <template #item.customer="{ item }">
            <div>{{ item.customer.name }}</div>
            <div class="text-muted sub">{{ item.sale_no }} · {{ item.opening_amount ? t('opening.title') : t(`channel.${item.channel}`) }}</div>
          </template>
          <!-- water tanks on the bill (API tanks, read only); bonus and gift tanks noted under them -->
          <template #item.tanks="{ item }">
            <span v-if="item.tanks?.total" class="num" :class="{ struck: item.status === 'VOID' }">{{ qty(item.tanks.total) }}</span>
            <div v-if="item.tanks?.free" class="text-muted sub">{{ t('sales.billFree', { n: qty(item.tanks.free) }) }}</div>
          </template>
          <!-- phone cards drop the Tanks column: the bill's tanks sit under its amount there -->
          <template #item.grand_total="{ item }">
            <div class="amt-stack">
              <span class="num" :class="{ struck: item.status === 'VOID' }">{{ kip(item.grand_total) }}</span>
              <span v-if="item.tanks?.total" class="phone-tanks">{{ qty(item.tanks.total) }} {{ t('common.tanks') }}<template v-if="item.tanks.free"> · {{ t('sales.billFree', { n: qty(item.tanks.free) }) }}</template></span>
            </div>
          </template>
          <template #item.balance_due="{ item }"><span v-if="item.status !== 'VOID' && item.balance_due" class="num">{{ kip(item.balance_due) }}</span></template>
          <template #item.payment_status="{ item }"><StatusChip :value="item.status === 'VOID' ? 'VOID' : item.payment_status" /></template>
          <template #no-data>
            <EmptyState icon="mdi-truck-delivery-outline" :title="t('sales.emptyTitle')" :body="t('sales.emptyBody')" />
          </template>
        </v-data-table-server>
      </template>

      <BonusPanel v-else />
    </v-card>

    <SaleFormDialog v-model="formOpen" :customer-id="formCustomer" :resume="formResume" @saved="onSaved" @week="list.load()" />
    <OpeningDebtDialog v-model="openingOpen" @saved="onSaved" />
    <SaleDetailDialog :sale-id="openId" @close="openId = null" @changed="list.load()" />
  </div>
</template>

<script setup>
import { mobileKeep } from '@/utils/mobileCards';
import { useRoute, useRouter } from 'vue-router';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useListSum } from '@/composables/useListSum';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useLookup } from '@/composables/useLookups';
import PageHeader from '@/components/PageHeader.vue';
import AppTabs from '@/components/AppTabs.vue';
import ExportButton from '@/components/ExportButton.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import SaleFormDialog from '@/components/sales/SaleFormDialog.vue';
import SaleDetailDialog from '@/components/sales/SaleDetailDialog.vue';
import BonusPanel from '@/components/sales/BonusPanel.vue';
import OpeningDebtDialog from '@/components/sales/OpeningDebtDialog.vue';
import { bonusCapped } from '@/utils/bonusCapped';
import { addDays, kip, qty, shortDate, shortDateTime, todayISO, customerLabel, dayFromQuery } from '@/utils/format';
import DateField from '@/components/DateField.vue';

const { t } = useI18n();
// the clock time a bill was entered, only when that was on the bill's own day (a back-dated bill has no time that day)
const typedAt = (s) => {
  const [d, hm] = shortDateTime(s.createdAt).split(' ');
  return d === shortDate(s.sale_date) ? hm : '';
};
const auth = useAuthStore();
const notify = useNotifyStore();
const customers = useLookup('customers');

const tab = ref('list');
const formOpen = ref(false);
const openingOpen = ref(false);
const openId = ref(null);
const today = todayISO();
// Opened from a dashboard card: show that one day
const route = useRoute();
const router = useRouter();
const linkDay = dayFromQuery(route.query.date);
// ?new=1 (the N shortcut) opens the new-sale form once, then leaves the address clean;
// &customer=<id> (ຂາຍ on a customer row) opens it on that customer
// &resume=1 (back from recording an agent's wash) opens the bill that was left half filled
const formCustomer = ref(null);
const formResume = ref(false);
watch(() => [route.query.new, route.query.resume], ([v, back]) => {
  if (v !== '1' && back !== '1') return;
  const id = Number(route.query.customer);
  formCustomer.value = Number.isInteger(id) && id > 0 ? id : null;
  formResume.value = back === '1';
  if (auth.can('sales.create')) formOpen.value = true;
  const { new: _, customer: __, resume: ___, ...rest } = route.query;
  router.replace({ query: rest });
}, { immediate: true });
const list = useList('/sales', { date_from: linkDay || addDays(today, -6), date_to: linkDay || today, customer_id: null, channel: null, payment_status: null });
onMounted(list.load);

const customerItems = computed(() => customers.items.value.map((c) => ({ ...c, label: customerLabel(c) })));
const channelItems = computed(() => ['AGENT', 'WEEKEND', 'VILLAGE'].map((v) => ({ value: v, title: t(`channel.${v}`) })));
const payStatusItems = computed(() => ['UNPAID', 'PARTIAL', 'PAID'].map((v) => ({ value: v, title: t(`status.${v}`) })));
const exportCols = computed(() => [
  { title: t('common.date'), value: (r) => shortDate(r.sale_date) },
  { title: 'No.', value: (r) => r.sale_no },
  { title: t('sales.customer'), value: (r) => r.customer?.name },
  { title: t('master.code'), value: (r) => r.customer?.code },
  { title: t('sales.channel'), value: (r) => (r.opening_amount ? t('opening.title') : t(`channel.${r.channel}`)) },
  { title: t('common.tanks'), value: (r) => r.tanks?.total || null },
  { title: `${t('reports.bonus')} / ${t('reports.gift')}`, value: (r) => r.tanks?.free || null },
  { title: t('sales.grandTotal'), value: (r) => r.grand_total },
  { title: t('sales.balance'), value: (r) => (r.status === 'VOID' ? 0 : r.balance_due) },
  { title: t('common.status'), value: (r) => t(`status.${r.status === 'VOID' ? 'VOID' : r.payment_status}`) },
]);
const headers = computed(() => mobileKeep([
  { title: t('common.date'), key: 'sale_date', sortable: false },
  { title: t('sales.customer'), key: 'customer', sortable: false },
  { title: t('common.tanks'), key: 'tanks', align: 'end', sortable: false },
  { title: t('sales.grandTotal'), key: 'grand_total', align: 'end', sortable: false },
  { title: t('sales.balance'), key: 'balance_due', align: 'end', sortable: false },
  { title: t('common.status'), key: 'payment_status', sortable: false },
], ['customer', 'sale_date', 'grand_total', 'payment_status'], { amount: 'grand_total' }));

// Strip above the table: every bill the filters match (void bills shown apart, not counted)
const sum = useListSum(list, '/sales', (rows) => {
  const live = rows.filter((r) => r.status !== 'VOID');
  return {
    bills: live.length,
    tanks: live.reduce((a, r) => a + (r.tanks?.total || 0), 0),
    total: live.reduce((a, r) => a + Number(r.grand_total), 0),
    owed: live.reduce((a, r) => a + Number(r.balance_due), 0),
    voided: rows.length - live.length,
  };
});

function onSaved(sale) {
  notify.success(t('sales.saved', { no: sale.sale_no }));
  bonusCapped(sale);
  list.load();
}
</script>

<style scoped>
.phone-tanks {
  display: none;
}
.v-data-table__tr--mobile .phone-tanks {
  display: block;
  font-size: var(--fs-xs);
  font-weight: 400;
  color: var(--c-text-muted);
}
.sub {
  font-size: var(--fs-xs);
  line-height: 1.4;
}
.struck {
  text-decoration: line-through;
  color: var(--c-text-muted);
}
</style>
