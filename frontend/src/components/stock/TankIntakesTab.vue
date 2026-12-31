<template>
  <div>
    <!-- Each agent's own tanks left at the plant, and what came in / went out on the chosen day -->
    <div class="stored-head">
      <span class="field-label mb-0">{{ t('intake.storedTitle') }}</span>
      <div class="day-field"><DateField v-model="day" :label="t('common.date')" density="compact" hide-details /></div>
    </div>
    <ErrorState v-if="sum.error" :message="sum.error" class="ma-4" @retry="loadSummary()" />
    <div v-else-if="sum.agents.length && agentsShown.length" class="stored-grid">
      <div v-for="a in agentsShown" :key="a.id" class="stored-card">
        <div class="stored-name">{{ a.name }}</div>
        <div class="stored-qty num" :class="{ 'text-error': a.stored < 0 }">{{ qty(a.stored) }} <span class="unit">{{ t('intake.tanks') }}</span></div>
        <div class="split">
          <span><span class="text-muted">{{ t('intake.ready') }}</span> <b class="num">{{ qty(a.ready) }}</b></span>
          <span :class="{ 'text-warning': a.unwashed > 0 }"><span class="text-muted">{{ t('intake.unwashed') }}</span> <b class="num">{{ qty(a.unwashed) }}</b></span>
        </div>
        <div class="text-muted stored-sub">{{ t('intake.dayLine', { in: qty(a.brought), washed: qty(a.washed), out: qty(a.taken) }) }}</div>
        <div v-if="a.ready < 0 && a.stored >= 0" class="text-warning stored-sub">{{ t('intake.readyNeg', { n: qty(-a.ready) }) }}</div>
        <div v-if="a.stored < 0" class="text-error stored-sub">{{ t('intake.negative', { n: qty(-a.stored) }) }}</div>
        <!-- the agent is already known from the card: one tap opens the drop-off form on them -->
        <v-btn v-if="auth.can('production.manage')" variant="tonal" color="primary" size="small" prepend-icon="mdi-plus" class="card-act" @click="openForm(a.id)">{{ t('intake.new') }}</v-btn>
      </div>
    </div>
    <!-- Agents with nothing at the plant and nothing today fold into one line, so the ones that need work stay on top -->
    <p v-if="!sum.error && idleAgents.length" class="idle-line text-muted">
      {{ t('intake.idleN', { n: idleAgents.length }) }}<template v-if="!idleOpen">: {{ idleAgents.map((a) => a.name).join(', ') }}</template>
      <v-btn variant="text" size="small" color="primary" @click="idleOpen = !idleOpen">{{ idleOpen ? t('common.showLess') : t('intake.showIdle') }}</v-btn>
    </p>
    <p v-if="!sum.error && !sum.loading && !sum.agents.length" class="text-muted pa-4 mb-0">{{ t('intake.noAgents') }}</p>
    <v-divider class="mt-2" />

    <div class="filter-bar">
      <DateField v-model="list.filters.date_from" :label="t('common.from')" density="compact" hide-details />
      <DateField v-model="list.filters.date_to" :label="t('common.to')" density="compact" hide-details />
      <v-select v-model="list.filters.customer_id" :items="agents" :item-title="customerLabel" item-value="id" :label="t('customers.agent')" density="compact" hide-details clearable class="grow" />
    </div>
    <ErrorState v-if="list.error.value" :message="list.error.value" class="ma-4" @retry="list.load()" />
    <div v-if="listSum" class="summary-strip" aria-live="polite">
      <span>{{ t('ux.countItems') }}<b>{{ listSum.count.toLocaleString('en-US') }}</b></span>
      <span>{{ t('ux.tanksTotal') }}<b>{{ qty(listSum.qty) }}</b></span>
      <span v-if="listSum.voided" class="text-muted">{{ t('ux.voidedItems', { n: listSum.voided }) }}</span>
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
      @click:row="(_, { item }) => (open = item)"
    >
      <template #item.intake_date="{ item }">
        <div>{{ shortDate(item.intake_date) }}</div>
        <div class="text-muted sub">{{ item.intake_no }}</div>
      </template>
      <template #item.customer="{ item }">{{ item.customer?.name }}</template>
      <template #item.qty="{ item }"><span class="nobr"><span class="num" :class="{ struck: item.status === 'VOID' }">{{ qty(item.qty) }}</span><span class="text-muted sub d-sm-none"> {{ t('intake.tanks') }}</span></span></template>
      <template #item.status="{ value }"><StatusChip v-if="value !== 'ACTIVE'" :value="value" /></template>
      <template #no-data>
        <EmptyState icon="mdi-truck-delivery-outline" :title="t('intake.emptyTitle')" :body="t('intake.emptyBody')" />
      </template>
    </v-data-table-server>

    <!-- New drop-off -->
    <v-dialog :fullscreen="xs" v-model="formOpen" max-width="480" persistent>
      <v-card>
        <DialogHeader :title="t('intake.new')" :subtitle="t('intake.newSub')" icon="mdi-truck-delivery-outline" :disabled="saving" @close="formOpen = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="formError" type="error" density="compact" class="mb-3">{{ formError }}</v-alert>
          <DateField v-model="form.intake_date" warn-old :label="req(t('common.date'))" :max="today" :error-messages="check.msg('intake_date')" class="mb-3" />
          <v-autocomplete
            ref="agentField"
            v-model="form.customer_id"
            :items="agents"
            :item-title="customerLabel"
            item-value="id"
            :label="req(t('customers.agent'))"
            :error-messages="check.msg('customer_id')"
            :hint="picked ? t('intake.storedNow', { n: qty(picked.tanks_stored) }) : ''"
            persistent-hint
            class="mb-3"
          />
          <v-text-field ref="qtyField" v-model.number="form.qty" type="number" min="1" inputmode="numeric" :label="req(t('intake.qty'))" :suffix="t('intake.tanks')" :error-messages="check.msg('qty')" :hint="afterHint" persistent-hint class="mb-3" />
          <v-text-field v-model="form.note" :label="t('common.note')" />
        </v-card-text>
        <v-card-actions>
          <span class="req-note">{{ t('check.requiredNote') }}</span>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="formOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(save)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Detail -->
    <v-dialog :model-value="!!open" max-width="480" @update:model-value="!$event && (open = null)">
      <v-card v-if="open">
        <DialogHeader :title="open.intake_no" icon="mdi-truck-delivery-outline" @close="open = null"><StatusChip :value="open.status" /></DialogHeader>
        <v-card-text>
          <dl class="kv">
            <dt>{{ t('common.date') }}</dt><dd>{{ shortDate(open.intake_date) }}</dd>
            <dt>{{ t('customers.agent') }}</dt><dd>{{ open.customer?.name }}</dd>
            <dt>{{ t('intake.qty') }}</dt><dd>{{ qty(open.qty) }} {{ t('intake.tanks') }}</dd>
            <template v-if="open.note"><dt>{{ t('common.note') }}</dt><dd>{{ open.note }}</dd></template>
            <template v-if="open.status === 'VOID'"><dt>{{ t('void.reason') }}</dt><dd class="text-error">{{ open.void_reason }}</dd></template>
          </dl>
        </v-card-text>
        <v-card-actions v-if="open.status === 'ACTIVE' && auth.can('production.manage')">
          <v-btn color="error" variant="text" prepend-icon="mdi-cancel" @click="voidOpen = true">{{ t('intake.void') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    <VoidDialog v-model="voidOpen" :title="t('intake.voidTitle', { no: open?.intake_no })" :action="doVoid" @done="onVoided" />
  </div>
</template>

<script setup>
import { useDisplay } from 'vuetify';
import { mobileKeep } from '@/utils/mobileCards';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useListSum } from '@/composables/useListSum';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import DialogHeader from '@/components/DialogHeader.vue';
import DateField from '@/components/DateField.vue';
import { ICON } from '@/utils/icons';
import { addDays, customerLabel, qty, req, shortDate, todayISO } from '@/utils/format';

const { t } = useI18n();
const { xs } = useDisplay(); // data-entry dialogs fill a phone screen, like the sale and wash forms
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const customers = useLookup('customers');
const agents = computed(() => customers.items.value.filter((c) => c.category === 'AGENT' && c.is_active));

const today = todayISO();
const list = useList('/tank-intakes', { date_from: addDays(today, -6), date_to: today, customer_id: null });

// Strip above the table: every drop-off the filters match (void ones not counted)
const listSum = useListSum(list, '/tank-intakes', (rows) => {
  const live = rows.filter((r) => r.status !== 'VOID');
  const add = (k) => live.reduce((a, r) => a + Number(r[k] || 0), 0);
  return { count: live.length, voided: rows.length - live.length, qty: add('qty') };
});
onMounted(list.load);
// phone: one headline card per intake (agent · tanks on the right · date and TI number under), like expenses
const headers = computed(() => mobileKeep([
  { title: t('common.date'), key: 'intake_date', sortable: false },
  { title: t('customers.agent'), key: 'customer', sortable: false },
  { title: t('intake.qty'), key: 'qty', align: 'end', sortable: false },
  // a column of empty cells says nothing: shown only when the page has a voided intake
  ...(list.rows.value.some((r) => r.status !== 'ACTIVE') ? [{ title: t('common.status'), key: 'status', sortable: false }] : []),
], ['customer', 'intake_date', 'qty', 'status'], { amount: 'qty' }));

// Stored per agent on the chosen day
const day = ref(today);
const sum = reactive({ agents: [], loading: false, error: '' });
// An agent is idle when every figure is 0; the rest sort by what needs doing: missing drop-offs, then tanks waiting to wash, then most stored
const isIdle = (a) => ['stored', 'ready', 'unwashed', 'brought', 'washed', 'taken'].every((k) => !Number(a[k]));
const busyAgents = computed(() => sum.agents.filter((a) => !isIdle(a))
  .sort((x, y) => (Number(x.stored < 0) !== Number(y.stored < 0) ? (x.stored < 0 ? -1 : 1) : y.unwashed - x.unwashed || y.stored - x.stored)));
const idleAgents = computed(() => sum.agents.filter(isIdle));
const idleOpen = ref(false);
const agentsShown = computed(() => (idleOpen.value ? [...busyAgents.value, ...idleAgents.value] : busyAgents.value));
async function loadSummary() {
  if (!day.value) return;
  sum.loading = true;
  sum.error = '';
  try {
    sum.agents = (await api(`/tank-stock?date=${day.value}`)).agents;
  } catch (err) {
    sum.agents = [];
    sum.error = toMessage(err);
  } finally {
    sum.loading = false;
  }
}
onMounted(loadSummary);
watch(day, loadSummary);

// New drop-off
const formOpen = ref(false);
const saving = ref(false);
const formError = ref('');
const form = reactive({});
const picked = computed(() => agents.value.find((a) => a.id === form.customer_id));
const afterHint = computed(() => (picked.value && Number.isInteger(form.qty) && form.qty > 0
  ? t('intake.storedAfter', { n: qty(picked.value.tanks_stored + form.qty) }) : ''));
const qtyField = ref(null);
const agentField = ref(null);
// The quantity is the one thing left to type once the agent is known: put the caret there
// (after the dialog's opening transition, or after the agent is picked from the list)
const focusQty = () => setTimeout(() => qtyField.value?.focus(), 350);
function openForm(customerId = null) {
  Object.assign(form, { intake_date: today, customer_id: customerId, qty: null, note: '' });
  formError.value = '';
  check.reset();
  formOpen.value = true;
  if (customerId) focusQty();
  else setTimeout(() => agentField.value?.focus(), 350); // no agent yet: the agent is the first thing to pick
}
watch(() => form.customer_id, (id, was) => { if (formOpen.value && id && id !== was && !form.qty) focusQty(); });
const check = useFormCheck(() => ({
  intake_date: need(form.intake_date),
  customer_id: need(form.customer_id),
  qty: wholeNumber(form.qty, { max: 100000 }),
}));
async function save() {
  saving.value = true;
  formError.value = '';
  try {
    const intake = await api('/tank-intakes', { method: 'POST', body: { ...form } });
    formOpen.value = false;
    notify.success(t('intake.saved', { no: intake.intake_no, name: intake.customer?.name, n: qty(intake.qty) }));
    list.load();
    loadSummary();
  } catch (err) {
    formError.value = toMessage(err);
    check.fromServer(err);
  } finally {
    saving.value = false;
  }
}

// Detail and void
const open = ref(null);
const voidOpen = ref(false);
const doVoid = (reason) => api(`/tank-intakes/${open.value.id}/void`, { method: 'POST', body: { reason } });
function onVoided(updated) {
  open.value = updated;
  notify.success(t('intake.voided'));
  list.load();
  loadSummary();
}

defineExpose({ openForm });
</script>

<style scoped>
.stored-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  padding: var(--sp-3) var(--sp-4) var(--sp-2);
  flex-wrap: wrap;
}
.day-field {
  flex: 0 0 180px;
}
.stored-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: var(--sp-3);
  padding: 0 var(--sp-4) var(--sp-3);
}
.stored-card {
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
  padding: var(--sp-3);
}
.card-act {
  margin-top: var(--sp-2);
}
.stored-name {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.stored-qty {
  text-align: left;
  font-size: var(--fs-xl, 1.5rem);
  font-weight: 700;
  color: var(--c-navy);
  margin: var(--sp-1) 0;
}
.stored-qty .unit {
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--c-text-muted);
}
.split {
  display: flex;
  gap: var(--sp-3);
  flex-wrap: wrap;
  font-size: var(--fs-sm);
  margin-bottom: var(--sp-1);
}
.stored-sub,
.sub {
  font-size: var(--fs-xs);
  line-height: 1.4;
}
.struck {
  text-decoration: line-through;
  color: var(--c-text-muted);
}
.idle-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-1) var(--sp-2);
  margin: 0;
  padding: var(--sp-2) var(--sp-4);
  font-size: var(--fs-sm);
}
</style>
