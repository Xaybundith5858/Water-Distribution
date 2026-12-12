<template>
  <div>
    <PageHeader :title="t('nav.delivery')" :subtitle="t('delivery.subtitle')">
      <v-btn v-if="auth.can('delivery.manage')" color="primary" variant="flat" prepend-icon="mdi-plus" @click="formOpen = true">{{ t('delivery.newRun') }}</v-btn>
    </PageHeader>

    <v-alert v-if="carryCount" type="info" variant="tonal" density="compact" icon="mdi-account-clock-outline" class="mb-4">
      {{ t('delivery.carryCount', { n: carryCount }) }}
    </v-alert>

    <v-card>
      <div class="filter-bar run-filters">
        <DateField v-model="list.filters.date_from" :label="t('common.from')" density="compact" hide-details />
        <DateField v-model="list.filters.date_to" :label="t('common.to')" density="compact" hide-details />
        <!-- unlike other lists the range runs a week ahead: runs are planned before the day -->
        <span class="text-muted sub range-hint">{{ t('delivery.rangeHint') }}</span>
        <v-select v-model="list.filters.status" :items="withAll(statusItems, 'title', 'value')" :label="t('common.status')" density="compact" hide-details :clearable="!xs" />
        <v-select v-model="list.filters.driver_id" :items="withAll(driverItems, 'nickname', 'id')" item-title="nickname" item-value="id" :label="t('delivery.driver')" density="compact" hide-details :clearable="!xs" />
        <v-select v-model="list.filters.vehicle_id" :items="withAll(vehicleItems, 'label', 'id')" item-title="label" item-value="id" :label="t('delivery.vehicle')" density="compact" hide-details :clearable="!xs" />
      </div>
      <ErrorState v-if="list.error.value" :message="list.error.value" class="ma-4" @retry="list.load()" />
      <div v-if="listSum" class="summary-strip" aria-live="polite">
        <span>{{ t('ux.runs') }}<b>{{ listSum.count.toLocaleString('en-US') }}</b></span>
        <span>{{ t('ux.tanksLoaded') }}<b>{{ qty(listSum.loaded) }}</b></span>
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
        @click:row="(_, { item }) => router.push(`/delivery/${item.id}`)"
      >
        <template #item.run_date="{ item }">
          <div>{{ shortDate(item.run_date) }}</div>
          <div class="cell-sub">{{ t(`shift.${item.shift}`) }}</div>
        </template>
        <template #item.run_no="{ item }">
          <div>{{ item.run_no }}</div>
          <div class="cell-sub">{{ item.vehicle?.plate_no }} · {{ item.driver?.nickname }}</div>
        </template>
        <template #item.progress="{ item }">
          <span class="num">{{ item.stop_counts.delivered }} / {{ item.stop_counts.total }}</span>
          <!-- the same progress bar as the run page: delivered out of all stops -->
          <v-progress-linear v-if="item.stop_counts.total" :model-value="(item.stop_counts.delivered / item.stop_counts.total) * 100" color="success" bg-color="#d9e0e8" bg-opacity="1" height="4" rounded class="run-bar" :aria-label="`${item.stop_counts.delivered} / ${item.stop_counts.total}`" />
          <div v-if="item.stop_counts.skipped || item.stop_counts.carried" class="cell-sub">
            <span v-if="item.stop_counts.skipped">{{ t('status.SKIPPED') }} {{ item.stop_counts.skipped }}</span>
            <span v-if="item.stop_counts.skipped && item.stop_counts.carried"> · </span>
            <span v-if="item.stop_counts.carried">{{ t('status.CARRIED') }} {{ item.stop_counts.carried }}</span>
          </div>
        </template>
        <template #item.qty_loaded="{ item }"><span class="num">{{ qty(item.qty_loaded) }}</span></template>
        <template #item.status="{ item }"><StatusChip :value="item.status" /></template>
        <template #no-data>
          <EmptyState icon="mdi-map-marker-path" :title="t('delivery.emptyTitle')" :body="t('delivery.emptyBody')" />
        </template>
      </v-data-table-server>
    </v-card>

    <RunFormDialog v-model="formOpen" @saved="onSaved" />
  </div>
</template>

<script setup>
import { useDisplay } from 'vuetify';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useListSum } from '@/composables/useListSum';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import RunFormDialog from '@/components/delivery/RunFormDialog.vue';
import { addDays, qty, shortDate, todayISO } from '@/utils/format';
import DateField from '@/components/DateField.vue';
import { mobileKeep } from '@/utils/mobileCards';
import { useLookup } from '@/composables/useLookups';

const { t } = useI18n();
const router = useRouter();
const auth = useAuthStore();
const notify = useNotifyStore();

const formOpen = ref(false);
// ?new=1 (the driver's card on the dashboard) opens the open-run form once, then leaves the address clean
const route = useRoute();
onMounted(() => {
  if (route.query.new !== '1') return;
  if (auth.can('delivery.manage')) formOpen.value = true;
  const { new: _, ...rest } = route.query;
  router.replace({ query: rest });
});
const carryCount = ref(0);
const today = todayISO();
// last 7 days like every list, plus runs planned ahead
const list = useList('/delivery/runs', { date_from: addDays(today, -6), date_to: addDays(today, 7), status: null, driver_id: null, vehicle_id: null });
// filters: one driver's or one truck's runs (inactive ones included, old runs still name them)
const vehicles = useLookup('vehicles');
const employees = useLookup('employees');
const vehicleItems = computed(() => vehicles.items.value.map((v) => ({ ...v, label: [v.plate_no, v.name].filter(Boolean).join(' · ') })));
const driverItems = computed(() => employees.items.value.filter((e) => e.is_driver));

// Strip above the table: every trip the filters match
const listSum = useListSum(list, '/delivery/runs', (rows) => {
  const live = rows.filter((r) => r.status !== 'VOID');
  const add = (k) => live.reduce((a, r) => a + Number(r[k] || 0), 0);
  return { count: live.length, voided: rows.length - live.length, loaded: add('qty_loaded') };
});

onMounted(async () => {
  list.load();
  try {
    carryCount.value = (await api('/delivery/carryover')).data.length;
  } catch {
    carryCount.value = 0; // the banner is a hint; the list above shows its own error
  }
});

// phones: no room for a clear button in three narrow boxes, so each list starts with "all"
const { xs } = useDisplay();
const withAll = (items, title, value) => (xs.value ? [{ [title]: t('delivery.filterAll'), [value]: null }, ...items] : items);
const statusItems = computed(() => ['OPEN', 'CLOSED', 'VOID'].map((v) => ({ value: v, title: t(`status.${v}`) })));
// Phone: one card per run like the sales list: run no. (truck · driver) as the title, progress at its right,
// then the date and status; tanks loaded on tap
const headers = computed(() => mobileKeep([
  { title: t('common.date'), key: 'run_date', sortable: false },
  { title: t('delivery.run'), key: 'run_no', sortable: false },
  { title: t('delivery.done'), key: 'progress', align: 'end', sortable: false },
  { title: t('delivery.loaded'), key: 'qty_loaded', align: 'end', sortable: false },
  { title: t('common.status'), key: 'status', sortable: false },
], ['run_no', 'run_date', 'progress', 'status'], { amount: 'progress' }));

function onSaved(run) {
  notify.success(t('delivery.opened', { no: run.run_no }));
  router.push(`/delivery/${run.id}`);
}
</script>

<style scoped>
.run-bar {
  width: 72px;
  margin: 4px 0 0 auto;
}
/* the note goes under the filters on its own line: in the middle of the row it pushed the truck filter to a second line */
.range-hint {
  order: 99;
  flex-basis: 100%;
  margin-top: calc(-1 * var(--sp-2));
}
/* phones: dates on one row, the three pickers on the next, then the list */
@media (max-width: 599.98px) {
  .run-filters .v-select {
    flex: 1 1 0;
  }
  .run-filters .v-select :deep(.v-field) {
    padding-inline-end: 4px;
  }
  .run-filters .v-select :deep(.v-field__input) {
    padding-inline: 10px 0;
  }
}
</style>
