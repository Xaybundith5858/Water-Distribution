<template>
  <div>
    <PageHeader :title="t('nav.money')" :subtitle="t('money.subtitle')">
      <template v-if="auth.can('money.manage')">
        <v-btn variant="text" prepend-icon="mdi-counter" @click="openAction('count')">{{ t('money.count') }}</v-btn>
        <v-btn v-if="auth.can('money.adjust')" variant="text" prepend-icon="mdi-tune-variant" @click="openAction('adjust')">{{ t('money.adjust') }}</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-swap-horizontal" @click="openAction('transfer')">{{ t('money.transfer') }}</v-btn>
      </template>
    </PageHeader>

    <ErrorState v-if="summaryError" :message="summaryError" class="mb-4" @retry="loadSummary()" />
    <v-card v-if="summary && !summary.accounts.length">
      <EmptyState icon="mdi-wallet-outline" :title="t('money.emptyTitle')" :body="t('money.emptyBody')" />
    </v-card>

    <template v-else-if="summary">
      <div class="totals">
        <KpiCard :label="t('money.totalCash')" :value="kip(summary.totals.cash)" :unit="t('common.kip')" icon="mdi-cash" tone="success" />
        <KpiCard :label="t('money.totalBank')" :value="kip(summary.totals.bank)" :unit="t('common.kip')" icon="mdi-bank-outline" tone="info" />
        <KpiCard :label="t('money.totalAll')" :value="kip(summary.totals.all)" :unit="t('common.kip')" icon="mdi-wallet-outline" tone="primary" />
      </div>

      <section v-for="group in shownGroups" :key="group.type" class="acc-group">
        <div class="group-label">{{ t(`money.type.${group.type}`) }} <span class="group-count">{{ group.count }}</span></div>
        <div class="accounts">
          <button v-for="a in group.items" :key="a.id" type="button" class="account" :class="{ selected: a.id === selectedId }" :aria-pressed="a.id === selectedId" @click="pickAccount(a.id)">
            <span class="acc-icon" :class="a.type === 'CASH' ? 'cash' : 'bank'"><v-icon :icon="a.type === 'CASH' ? 'mdi-cash' : 'mdi-bank-outline'" size="18" /></span>
            <div class="acc-text">
              <div class="acc-name" :title="a.name">{{ a.name }}</div>
              <div class="text-muted acc-sub">{{ a.holder?.nickname || t(`money.type.${a.type}`) }}</div>
            </div>
            <div class="num acc-bal" :class="{ zero: !a.balance }">{{ kip(a.balance) }}</div>
          </button>
        </div>
      </section>
      <!-- Phones: only the chosen account shows, so its entries are near the top; the rest open on tap -->
      <v-btn v-if="collapsible" variant="tonal" color="primary" block class="mt-3 acc-toggle" :append-icon="showAll ? 'mdi-chevron-up' : 'mdi-chevron-down'" :aria-expanded="showAll" @click="showAll = !showAll">
        {{ showAll ? t('common.showLess') : t('ux.otherAccounts', { n: summary.accounts.length - 1 }) }}
      </v-btn>
    </template>
    <v-skeleton-loader v-else-if="!summaryError" type="card" />

    <v-card v-if="selected" class="mt-4">
      <div class="card-head ledger-head">
        <span class="acc-icon" :class="selected.type === 'CASH' ? 'cash' : 'bank'"><v-icon :icon="selected.type === 'CASH' ? 'mdi-cash' : 'mdi-bank-outline'" size="18" /></span>
        <h2>{{ selected.name }}</h2>
        <span class="text-muted ledger-holder">{{ selected.holder?.nickname || t(`money.type.${selected.type}`) }}</span>
      </div>
      <AppTabs v-model="tab" :label="selected.name" :items="[{ value: 'moves', title: t('money.movements') }, { value: 'transfers', title: t('money.transfers') }, { value: 'counts', title: t('money.counts'), show: selected.type === 'CASH' }]" />
      <v-divider />

      <template v-if="tab === 'moves'">
        <div class="filter-bar dates-stack">
          <DateField v-model="moves.filters.date_from" :label="t('common.from')" density="compact" hide-details clearable />
          <DateField v-model="moves.filters.date_to" :label="t('common.to')" density="compact" hide-details clearable />
        </div>
        <div v-if="moveSum" class="summary-strip" aria-live="polite">
          <span>{{ t('ux.countItems') }}<b>{{ moveSum.count.toLocaleString('en-US') }}</b></span>
          <span>{{ t('ux.moneyIn') }}<b :class="moveSum.in ? 'text-success' : ''">{{ moveSum.in ? '+' : '' }}{{ kip(moveSum.in) }}</b></span>
          <span>{{ t('ux.moneyOut') }}<b :class="moveSum.out ? 'text-error' : ''">{{ moveSum.out ? '−' : '' }}{{ kip(moveSum.out) }}</b></span>
          <span>{{ t('ux.balanceNow') }}<b>{{ kip(selected.balance) }}</b></span>
        </div>
      </template>
      <v-data-table-server
        v-if="tab === 'moves'"
        v-model:page="moves.page.value"
        :items-per-page="moves.limit"
        :items-per-page-options="[moves.limit]"
        :headers="moveHeaders"
        :items="moves.rows.value"
        :items-length="moves.total.value"
        :loading="moves.loading.value"
        class="compact-cards headline-cards"
        v-mobile-more="[t('ux.more'), t('common.showLess')]"
        density="comfortable"
      >
        <template #item.moved_at="{ value }">{{ shortDateTime(value) }}</template>
        <!-- the source opens the page that holds the document (that day's list), or the transfers tab here -->
        <template #item.source="{ item, value }">
          <router-link v-if="sourceLink(item)" :to="sourceLink(item)" class="src-link" @click.stop>{{ t(`money.source.${value}`) }}</router-link>
          <a v-else-if="value === 'TRANSFER'" href="#" class="src-link" @click.prevent.stop="tab = 'transfers'">{{ t(`money.source.${value}`) }}</a>
          <template v-else>{{ t(`money.source.${value}`) }}</template>
        </template>
        <template #item.amount="{ value }"><span class="num" :class="value < 0 ? 'text-error' : 'text-success'">{{ value > 0 ? '+' : '' }}{{ kip(value) }}</span></template>
        <template #item.balance_after="{ value }"><span class="num">{{ value == null ? '' : kip(value) }}</span></template>
        <template #no-data><EmptyState icon="mdi-swap-vertical" :title="t('money.noMoves')" /></template>
      </v-data-table-server>

      <v-data-table-server
        v-else-if="tab === 'transfers'"
        v-model:page="transfers.page.value"
        :items-per-page="transfers.limit"
        :items-per-page-options="[transfers.limit]"
        :headers="transferHeaders"
        :items="transfers.rows.value"
        :items-length="transfers.total.value"
        :loading="transfers.loading.value"
        class="compact-cards headline-cards"
        v-mobile-more="[t('ux.more'), t('common.showLess')]"
        density="comfortable"
      >
        <template #item.transferred_at="{ item }">
          <div>{{ shortDateTime(item.transferred_at) }}</div>
          <div class="text-muted sub">{{ item.transfer_no }}</div>
        </template>
        <template #item.route="{ item }">{{ item.fromAccount.name }} → {{ item.toAccount.name }}</template>
        <template #item.amount="{ item }"><span class="num" :class="{ struck: item.status === 'VOID' }">{{ kip(item.amount) }}</span></template>
        <template #item.status="{ value }"><StatusChip v-if="value !== 'ACTIVE'" :value="value" /></template>
        <template #item.actions="{ item }">
          <span class="row-acts"><RowAction v-if="item.status === 'ACTIVE' && auth.can('money.manage')" :icon="ICON.void" :tip="t('common.void')" danger @click="voidTarget = item" /></span>
        </template>
        <template #no-data><EmptyState icon="mdi-swap-horizontal" :title="t('money.noTransfers')" /></template>
      </v-data-table-server>

      <v-data-table-server
        v-else
        v-model:page="counts.page.value"
        :items-per-page="counts.limit"
        :items-per-page-options="[counts.limit]"
        :headers="countHeaders"
        :items="counts.rows.value"
        :items-length="counts.total.value"
        :loading="counts.loading.value"
        class="compact-cards headline-cards"
        v-mobile-more="[t('ux.more'), t('common.showLess')]"
        density="comfortable"
      >
        <template #item.counted_at="{ value }">{{ shortDateTime(value) }}</template>
        <template #item.system_balance="{ value }"><span class="num">{{ kip(value) }}</span></template>
        <template #item.counted_amount="{ value }"><span class="num">{{ kip(value) }}</span></template>
        <template #item.diff="{ value }"><span class="num" :class="value === 0 ? 'text-success' : 'text-error'">{{ value > 0 ? '+' : '' }}{{ kip(value) }}</span></template>
        <template #no-data><EmptyState icon="mdi-counter" :title="t('money.noCounts')" /></template>
      </v-data-table-server>
    </v-card>

    <!-- Transfer / adjust / count -->
    <v-dialog :fullscreen="xs" v-model="action.open" max-width="480" persistent>
      <v-card>
        <DialogHeader :title="t(`money.${action.kind}`)" :icon="ICON[action.kind] || ICON.money" :disabled="action.saving" @close="action.open = false" />
        <v-card-text class="pt-4">
          <p class="text-muted mb-4 hint">{{ t(`money.${action.kind}Hint`) }}</p>
          <v-alert v-if="action.error" type="error" density="compact" class="mb-3">{{ action.error }}</v-alert>
          <template v-if="action.kind === 'transfer'">
            <v-select v-model="action.from" :items="accountItems" item-title="label" item-value="id" :label="req(t('money.from'))" :error-messages="check.msg('from')" />
            <v-select v-model="action.to" :items="accountItems.filter((a) => a.id !== action.from)" item-title="label" item-value="id" :label="req(t('money.to'))" :error-messages="check.msg('to')" />
            <KipField v-model.number="action.amount" :label="req(t('common.amount'))" :suffix="t('common.kip')" :error-messages="check.msg('amount', fundsMsg)" />
          </template>
          <template v-else-if="action.kind === 'adjust'">
            <v-select v-model="action.account" :items="accountItems" item-title="label" item-value="id" :label="req(t('money.account'))" :error-messages="check.msg('account')" />
            <v-btn-toggle v-model="action.source" mandatory density="comfortable" variant="outlined" divided color="primary" class="mb-4">
              <v-btn value="OPENING">{{ t('money.source.OPENING') }}</v-btn>
              <v-btn value="ADJUST">{{ t('money.source.ADJUST') }}</v-btn>
            </v-btn-toggle>
            <KipField signed v-model.number="action.amount" :label="req(t('common.amount'))" :suffix="t('common.kip')" :hint="action.source === 'ADJUST' ? t('money.adjustSign') : ''" persistent-hint :error-messages="check.msg('amount', fundsMsg)" />
          </template>
          <template v-else>
            <v-select v-model="action.account" :items="accountItems.filter((a) => a.type === 'CASH')" item-title="label" item-value="id" :label="req(t('money.account'))" :error-messages="check.msg('account')" />
            <KipField v-model.number="action.amount" :label="req(t('money.counted'))" :suffix="t('common.kip')" :error-messages="check.msg('amount')" />
          </template>
          <v-text-field v-model="action.note" :label="action.kind === 'adjust' ? req(t('common.note')) : t('common.note')" class="mt-2" :error-messages="check.msg('note')" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="action.saving" @click="action.open = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="action.saving" @click="check.submit(trySubmit)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
        <RiskDialog ref="risk" />
      </v-card>
    </v-dialog>

    <VoidDialog :model-value="!!voidTarget" :title="t('money.voidTransfer', { no: voidTarget?.transfer_no })" :action="doVoid" @update:model-value="!$event && (voidTarget = null)" @done="afterChange(t('common.voided'))" />
  </div>
</template>

<script setup>
import { mainCash } from '@/utils/accounts';
import KipField from '@/components/KipField.vue';
import RiskDialog from '@/components/RiskDialog.vue';
import { mobileKeep } from '@/utils/mobileCards';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useListSum } from '@/composables/useListSum';
import DateField from '@/components/DateField.vue';
import { useApiError } from '@/composables/useApiError';
import { useFunds } from '@/composables/useFunds';
import PageHeader from '@/components/PageHeader.vue';
import AppTabs from '@/components/AppTabs.vue';
import EmptyState from '@/components/EmptyState.vue';
import KpiCard from '@/components/KpiCard.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import { addDays, kip, nowLocalInput, shortDateTime, todayISO, req } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import RowAction from '@/components/RowAction.vue';

const { t } = useI18n();
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();

const summary = ref(null);
const summaryError = ref('');
const selectedId = ref(null);
const tab = ref('moves');
const sourceLink = (m) => {
  const date = todayISO(new Date(m.moved_at));
  if (m.source === 'PAYMENT' && auth.can('payments.view')) return { name: 'payments', query: { date } };
  if (m.source === 'EXPENSE' && auth.can('expenses.view')) return { name: 'expenses', query: { date } };
  if (m.source === 'PAYROLL' && auth.can('payroll.manage')) return { name: 'payroll', query: { tab: 'month' } };
  if (m.source === 'ADVANCE' && auth.can('payroll.manage')) return { name: 'payroll', query: { tab: 'advances' } };
  return null;
};
const selected = computed(() => summary.value?.accounts.find((a) => a.id === selectedId.value));
const accountGroups = computed(() => ['CASH', 'BANK']
  .map((type) => ({ type, items: (summary.value?.accounts || []).filter((a) => a.type === type) }))
  .filter((g) => g.items.length));
// Phones list only the chosen account until "other accounts" is tapped (16 cards pushed the entries off screen)
const { xs } = useDisplay();
const showAll = ref(false);
const collapsible = computed(() => xs.value && (summary.value?.accounts.length || 0) > 1);
const shownGroups = computed(() => accountGroups.value
  .map((g) => ({ ...g, count: g.items.length, items: collapsible.value && !showAll.value ? g.items.filter((a) => a.id === selectedId.value) : g.items }))
  .filter((g) => g.items.length));
function pickAccount(id) {
  selectedId.value = id;
  showAll.value = false;
}
const accountItems = computed(() => (summary.value?.accounts || []).map((a) => ({ ...a, label: `${a.name} (${kip(a.balance)})` })));

async function loadSummary() {
  summaryError.value = '';
  try {
    summary.value = await api('/money/summary');
    // first open: the signed-in person's own cash account (the money they hold), else the first one
    if (!selected.value) {
      const me = auth.user?.employee?.id;
      const own = me != null && summary.value.accounts.find((a) => (a.holder_employee_id ?? a.holder?.id) === me);
      const cash = summary.value.accounts.filter((a) => a.type === 'CASH');
      selectedId.value = (own || mainCash(cash) || summary.value.accounts[0])?.id ?? null;
    }
  } catch (err) {
    summaryError.value = toMessage(err);
  }
}
onMounted(loadSummary);

const moves = useList(() => `/money/accounts/${selectedId.value}/movements`, { date_from: addDays(todayISO(), -6), date_to: todayISO() }); // last 7 days like every list; clear the dates to see everything
// In / out for the dates picked (all dates when empty); the balance column comes from the API (balance_after)
const moveSum = useListSum(moves, () => `/money/accounts/${selectedId.value}/movements`, (rows) => ({
  count: rows.length,
  in: rows.filter((r) => r.amount > 0).reduce((x, r) => x + Number(r.amount), 0),
  out: rows.filter((r) => r.amount < 0).reduce((x, r) => x - Number(r.amount), 0),
}));
const transfers = useList('/money/transfers', { account_id: null });
const counts = useList('/money/cash-counts', { money_account_id: null });

// A filter change also triggers a load; useList drops the stale response, so the extra call is harmless
function loadTab() {
  if (!selectedId.value) return;
  if (tab.value === 'moves') moves.load();
  if (tab.value === 'transfers') {
    transfers.filters.account_id = selectedId.value;
    transfers.load();
  }
  if (tab.value === 'counts') {
    counts.filters.money_account_id = selectedId.value;
    counts.load();
  }
}
watch([selectedId, tab], () => {
  if (tab.value === 'counts' && selected.value?.type !== 'CASH') tab.value = 'moves';
  else loadTab();
});

// Phone cards: what moved and when on top with the amount at the right; the rest on tap
const moveHeaders = computed(() => mobileKeep([
  // moved_at is when the entry was saved, not the document's date (a wash saved late shows today)
  { title: t('ux.recordedAt'), key: 'moved_at', sortable: false },
  { title: t('money.sourceLabel'), key: 'source', sortable: false },
  { title: t('common.note'), key: 'note', sortable: false },
  { title: t('common.amount'), key: 'amount', align: 'end', sortable: false },
  { title: t('ux.balanceAfter'), key: 'balance_after', align: 'end', sortable: false },
  // phone card: the note (the document number, e.g. PM-…) stays on the card instead of under ເບິ່ງເພີ່ມ
], ['source', 'moved_at', 'note', 'amount'], { amount: 'amount' }));
const transferHeaders = computed(() => mobileKeep([
  { title: t('common.date'), key: 'transferred_at', sortable: false },
  { title: t('money.route'), key: 'route', sortable: false },
  { title: t('common.amount'), key: 'amount', align: 'end', sortable: false },
  { title: t('common.status'), key: 'status', sortable: false },
  { title: '', key: 'actions', align: 'end', sortable: false },
], ['route', 'transferred_at', 'amount', 'status'], { amount: 'amount' }));
const countHeaders = computed(() => mobileKeep([
  { title: t('common.date'), key: 'counted_at', sortable: false },
  { title: t('money.system'), key: 'system_balance', align: 'end', sortable: false },
  { title: t('money.counted'), key: 'counted_amount', align: 'end', sortable: false },
  { title: t('money.diff'), key: 'diff', align: 'end', sortable: false },
  { title: t('common.note'), key: 'note', sortable: false },
], ['counted_at', 'diff'], { amount: 'diff' }));

const action = reactive({ open: false, kind: 'transfer', from: null, to: null, account: null, source: 'OPENING', amount: null, note: '', saving: false, error: '' });
function openAction(kind) {
  Object.assign(action, {
    open: true, kind, from: selectedId.value, to: null, account: kind === 'count' && selected.value?.type !== 'CASH' ? null : selectedId.value,
    source: 'OPENING', amount: null, note: '', saving: false, error: '',
  });
  check.reset();
}
// Money out (a transfer, or a negative adjustment) cannot be more than the account holds
const shortOf = useFunds();
const accountOf = (id) => (summary.value?.accounts || []).find((a) => a.id === id);
const fundsMsg = computed(() => {
  if (action.kind === 'transfer') return shortOf(accountOf(action.from), action.amount);
  if (action.kind === 'adjust' && action.source === 'ADJUST' && action.amount < 0) return shortOf(accountOf(action.account), -action.amount);
  return '';
});
const check = useFormCheck(() => {
  const n = action.amount;
  const funds = fundsMsg.value && { text: fundsMsg.value };
  if (action.kind === 'transfer') return { from: need(action.from), to: need(action.to), amount: wholeNumber(n), funds };
  if (action.kind === 'adjust') {
    const amount = need(n) || (!Number.isInteger(n) && 'integer') || (n === 0 && 'notZero');
    return { account: need(action.account), amount, note: need(action.note), funds };
  }
  return { account: need(action.account), amount: wholeNumber(n, { min: 0 }) };
});

// The same amount moved between the same two accounts today already: asked before it goes twice
const risk = ref(null);
async function sameTransfer() {
  const res = await api(`/money/transfers?account_id=${action.from}&limit=100`);
  const twin = res.data.find((x) => x.status !== 'VOID' && x.from_account_id === action.from && x.to_account_id === action.to
    && Number(x.amount) === action.amount && nowLocalInput(new Date(x.transferred_at)).slice(0, 10) === todayISO());
  return twin ? t('risk.sameTransfer', { amount: kip(twin.amount), at: shortDateTime(twin.transferred_at), no: twin.transfer_no }) : '';
}
async function trySubmit() {
  if (action.kind === 'transfer') {
    action.saving = true;
    action.error = '';
    let go = false;
    try {
      go = await risk.value.ask([await sameTransfer()]);
    } catch (err) {
      action.error = toMessage(err);
    } finally {
      action.saving = false;
    }
    if (!go) return;
  }
  await submitAction();
}

async function submitAction() {
  action.saving = true;
  action.error = '';
  try {
    if (action.kind === 'transfer') {
      await api('/money/transfers', { method: 'POST', body: { from_account_id: action.from, to_account_id: action.to, amount: action.amount, note: action.note } });
    } else if (action.kind === 'adjust') {
      await api('/money/adjustments', { method: 'POST', body: { source: action.source, money_account_id: action.account, amount: action.amount, note: action.note } });
    } else {
      const c = await api('/money/cash-counts', { method: 'POST', body: { money_account_id: action.account, counted_amount: action.amount, note: action.note } });
      if (c.diff !== 0) notify.error(t('money.countDiff', { diff: kip(c.diff) }));
    }
    action.open = false;
    afterChange(t('common.saved'));
  } catch (err) {
    action.error = toMessage(err);
  } finally {
    action.saving = false;
  }
}

const voidTarget = ref(null);
const doVoid = (reason) => api(`/money/transfers/${voidTarget.value.id}/void`, { method: 'POST', body: { reason } });

async function afterChange(message) {
  if (message && !notify.show) notify.success(message);
  await loadSummary();
  loadTab();
}
</script>

<style scoped>
.totals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--sp-4);
  margin-bottom: var(--sp-5);
}
.acc-group + .acc-group {
  margin-top: var(--sp-4);
}
.group-label {
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--c-text-muted);
  margin-bottom: var(--sp-2);
}
.group-count {
  font-size: var(--fs-xs);
  padding: 0 7px;
  border-radius: 99px;
  background: #eceff3;
  margin-left: var(--sp-1);
}
.accounts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: var(--sp-3);
}
.account {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-3) var(--sp-4);
  background: var(--c-surface);
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
  text-align: left;
  font: inherit;
  color: inherit;
  cursor: pointer;
  transition: border-color 0.12s, background 0.12s;
}
.account:hover {
  border-color: var(--c-border-strong);
  background: #fcfdfe;
}
.account:focus-visible {
  outline: 2px solid var(--c-primary);
  outline-offset: 1px;
}
.account.selected {
  border-color: var(--c-primary);
  background: var(--c-primary-soft);
  box-shadow: inset 0 0 0 1px var(--c-primary);
}
.acc-icon {
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  border-radius: var(--r-sm);
  display: grid;
  place-items: center;
}
.acc-icon.cash {
  background: var(--c-success-soft);
  color: var(--c-success);
}
.acc-icon.bank {
  background: var(--c-info-soft);
  color: var(--c-info);
}
.acc-text {
  flex: 1;
  min-width: 0;
}
.acc-name {
  font-weight: 500;
  line-height: 1.4;
  /* long names wrap to two lines instead of being cut */
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.ledger-head {
  gap: var(--sp-3);
  justify-content: flex-start;
}
.ledger-holder {
  font-size: var(--fs-sm);
}
.acc-sub {
  font-size: var(--fs-xs);
}
.acc-bal {
  font-weight: 600;
  color: var(--c-navy);
}
.acc-bal.zero {
  color: var(--c-text-muted); /* quieter than a balance, still readable (4.5:1) */
  font-weight: 500;
}
.sub {
  font-size: var(--fs-xs);
  line-height: 1.4;
}
.struck {
  text-decoration: line-through;
  color: var(--c-text-muted);
}
.hint {
  font-size: var(--fs-sm);
}
@media (max-width: 600px) {
  /* cash and bank side by side, the total under them */
  .totals {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--sp-3);
  }
  .totals > :last-child {
    grid-column: 1 / -1;
  }
  .acc-toggle {
    min-height: 44px;
  }
}
</style>
