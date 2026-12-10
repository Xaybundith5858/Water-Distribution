<template>
  <div>
    <div class="filter-bar">
      <MonthField v-model="period" :label="t('bonus.period')" density="compact" hide-details />
      <v-spacer />
      <v-btn v-if="auth.can('settings.manage')" variant="text" prepend-icon="mdi-pencil-outline" @click="manualOpen = true">{{ t('bonus.manual') }}</v-btn>
      <v-btn v-if="auth.can('customers.manage')" color="primary" variant="flat" prepend-icon="mdi-calculator-variant-outline" :loading="generating" :disabled="period > thisMonth" @click="generate">
        {{ t('bonus.generate') }}
      </v-btn>
    </div>
    <ErrorState v-if="error" :message="error" class="ma-4" @retry="load()" />
    <v-alert v-if="skipped.length" type="warning" density="compact" class="ma-4">
      {{ t('bonus.skipped', { names: skipped.join(', ') }) }}
    </v-alert>
    <p class="text-muted hint">{{ t('bonus.rule') }}</p>

    <v-data-table :headers="headers" v-mobile-more="[t('ux.more'), t('common.showLess')]" :items="rows" :loading="loading" :items-per-page="-1" hide-default-footer density="comfortable">
      <template #item.customer="{ item }">{{ item.customer.code }} · {{ item.customer.name }}</template>
      <template #item.bonus_bp="{ value }">{{ value / 100 }}%</template>
      <template #item.base_qty="{ value }"><span class="num">{{ qty(value) }}</span></template>
      <template #item.entitled_qty="{ value }"><span class="num strong">{{ qty(value) }}</span></template>
      <template #item.used_qty="{ value }"><span class="num">{{ qty(value) }}</span></template>
      <template #item.left="{ item }"><span class="num">{{ qty(item.entitled_qty - item.used_qty) }}</span></template>
      <template #item.status="{ value }"><StatusChip :value="value" /></template>
      <template #no-data>
        <EmptyState icon="mdi-gift-outline" :title="t('bonus.emptyTitle')" :body="t('bonus.emptyBody')" />
      </template>
    </v-data-table>

    <v-dialog v-model="manualOpen" max-width="480">
      <v-card>
        <DialogHeader :title="t('bonus.manual')" :icon="ICON.bonus" @close="manualOpen = false" />
        <v-card-text class="pt-4">
          <p class="text-muted mb-4">{{ t('bonus.manualHint') }}</p>
          <v-alert v-if="manualError" type="error" density="compact" class="mb-3">{{ manualError }}</v-alert>
          <v-select v-model="manual.customer_id" :items="agents" item-title="label" item-value="id" :label="`${t('sales.customer')} *`" :error-messages="manualCheck.msg('customer_id')" />
          <MonthField v-model="manual.period" :label="`${t('bonus.period')} *`" :error-messages="manualCheck.msg('period')" />
          <v-text-field v-model.number="manual.entitled_qty" type="number" min="0" :label="`${t('bonus.entitled')} *`" :error-messages="manualCheck.msg('entitled_qty')" />
          <v-text-field v-model="manual.note" :label="`${t('common.note')} *`" :error-messages="manualCheck.msg('note')" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="manualOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="manualSaving" @click="manualCheck.submit(saveManual)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { mobileKeep } from '@/utils/mobileCards';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { useLookup } from '@/composables/useLookups';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import { monthISO, qty, customerLabel } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import MonthField from '@/components/MonthField.vue';

const { t } = useI18n();
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const customers = useLookup('customers');

const thisMonth = monthISO();
const period = ref(thisMonth);
const rows = ref([]);
const loading = ref(false);
const error = ref('');
const generating = ref(false);
const skipped = ref([]);

const headers = computed(() => mobileKeep([
  { title: t('sales.customer'), key: 'customer', sortable: false },
  { title: t('bonus.rate'), key: 'bonus_bp', align: 'end' },
  { title: t('bonus.base'), key: 'base_qty', align: 'end' },
  { title: t('bonus.entitled'), key: 'entitled_qty', align: 'end' },
  { title: t('bonus.used'), key: 'used_qty', align: 'end' },
  { title: t('bonus.left'), key: 'left', align: 'end', sortable: false },
  { title: t('common.status'), key: 'status' },
], ['customer', 'left', 'status']));

async function load() {
  loading.value = true;
  error.value = '';
  try {
    rows.value = (await api(`/bonus-periods?period=${period.value}`)).data;
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    loading.value = false;
  }
}
watch(period, () => {
  skipped.value = [];
  if (period.value) load();
}, { immediate: true });

async function generate() {
  generating.value = true;
  error.value = '';
  try {
    const res = await api('/bonus-periods/generate', { method: 'POST', body: { period: period.value } });
    skipped.value = res.results.filter((r) => r.skipped).map((r) => r.name);
    notify.success(t('bonus.generated', { n: res.results.length - skipped.value.length }));
    await load();
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    generating.value = false;
  }
}

const agents = computed(() => customers.items.value.filter((c) => c.category === 'AGENT').map((c) => ({ ...c, label: customerLabel(c) })));
const manualOpen = ref(false);
const manualSaving = ref(false);
const manualError = ref('');
const manual = reactive({ customer_id: null, period: thisMonth, entitled_qty: null, note: '' });
const manualCheck = useFormCheck(() => ({
  customer_id: need(manual.customer_id),
  period: need(manual.period),
  entitled_qty: wholeNumber(manual.entitled_qty, { min: 0 }),
  note: need(manual.note),
}));
watch(manualOpen, (open) => {
  if (open) {
    Object.assign(manual, { customer_id: null, period: period.value, entitled_qty: null, note: '' });
    manualCheck.reset();
  }
  manualError.value = '';
});

async function saveManual() {
  manualSaving.value = true;
  manualError.value = '';
  try {
    await api('/bonus-periods/manual', { method: 'POST', body: { ...manual } });
    manualOpen.value = false;
    notify.success(t('common.saved'));
    if (manual.period === period.value) await load();
    else period.value = manual.period;
  } catch (err) {
    manualError.value = toMessage(err);
  } finally {
    manualSaving.value = false;
  }
}
</script>

<style scoped>
.hint {
  font-size: var(--fs-xs);
  padding: var(--sp-2) var(--sp-4) 0;
  margin: 0;
}
.strong {
  font-weight: 600;
  color: var(--c-navy);
}
</style>
