<template>
  <div class="company">
    <ErrorState v-if="loadError" :message="loadError" class="ma-4" />
    <v-skeleton-loader v-else-if="!form" type="article" />
    <div v-else class="layout">
      <section>
        <h2 class="section-title">{{ t('company.shop') }}</h2>
        <v-alert v-if="formError" type="error" density="compact" class="mb-3">{{ formError }}</v-alert>
        <v-text-field v-model="form.name" :label="`${t('company.name')} *`" class="mb-2" :error-messages="check.msg('name')" />
        <div class="grid-2">
          <v-text-field v-model="form.phone" :label="t('master.phone')" />
          <v-textarea v-model="form.address" :label="t('customers.address')" rows="1" auto-grow />
        </div>
        <v-text-field v-model="form.receipt_footer" :label="t('company.footer')" :hint="t('company.footerHint')" persistent-hint class="mb-4" />

        <h2 class="section-title">{{ t('company.rules') }}</h2>
        <div class="grid-2">
          <KipField v-model="form.wash_rate" :label="`${t('company.washRate')} *`" :suffix="t('common.kip')" :hint="t('company.washRateHint')" persistent-hint :error-messages="check.msg('wash_rate')" />
          <v-text-field v-model="form.debt_alert_days" type="number" min="1" :label="`${t('company.alertDays')} *`" :suffix="t('company.days')" :hint="t('company.alertDaysHint')" persistent-hint :error-messages="check.msg('debt_alert_days')" />
          <KipField v-model="form.tank_deposit_amount" :label="`${t('company.tankDeposit')} *`" :suffix="t('common.kip')" :hint="t('company.tankDepositHint')" persistent-hint class="mt-4" :error-messages="check.msg('tank_deposit_amount')" />
        </div>
        <v-alert v-if="rateChanged" type="info" variant="tonal" density="compact" class="mt-4">
          {{ t('company.rateChange', { from: kip(saved.wash_rate), to: kip(Number(form.wash_rate) || 0) }) }}
        </v-alert>

        <div class="actions">
          <span v-if="!dirty" class="text-muted no-change">{{ t('common.noChanges') }}</span>
          <v-btn variant="text" :disabled="!dirty || saving" @click="reset">{{ t('roles.undo') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" :disabled="!dirty" @click="check.submit(save)">{{ t('common.save') }}</v-btn>
        </div>
      </section>

      <!-- How the top and bottom of the 80mm slip will read -->
      <aside>
        <h2 class="section-title">{{ t('company.preview') }}</h2>
        <div class="slip">
          <div class="shop">{{ form.name || '—' }}</div>
          <div v-if="form.address">{{ form.address }}</div>
          <div v-if="form.phone">{{ form.phone }}</div>
          <div class="rule" />
          <div class="text-muted">{{ t('company.previewBody') }}</div>
          <div class="rule" />
          <div>{{ form.receipt_footer || t('print.thanks') }}</div>
        </div>
      </aside>
    </div>
  </div>
</template>

<script setup>
import KipField from '@/components/KipField.vue';
import { useFormCheck, need, wholeNumber } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { kip } from '@/utils/format';
import { ICON } from '@/utils/icons';

const { t } = useI18n();
const notify = useNotifyStore();
const toMessage = useApiError();

const saved = ref(null);
const form = ref(null);
const loadError = ref('');
const formError = ref('');
const saving = ref(false);

onMounted(async () => {
  try {
    saved.value = await api('/settings/company');
    reset();
  } catch (err) {
    loadError.value = toMessage(err);
  }
});

function reset() {
  formError.value = '';
  check.reset();
  form.value = Object.fromEntries(Object.entries(saved.value).map(([k, v]) => [k, v ?? '']));
}

const check = useFormCheck(() => ({
  name: need(form.value?.name),
  wash_rate: wholeNumber(form.value?.wash_rate, { min: 0 }),
  debt_alert_days: wholeNumber(form.value?.debt_alert_days),
  tank_deposit_amount: wholeNumber(form.value?.tank_deposit_amount, { min: 0 }),
}));
const valid = computed(() => check.ok.value);
const payload = computed(() => ({
  name: form.value.name.trim(),
  phone: form.value.phone?.trim() || null,
  address: form.value.address?.trim() || null,
  receipt_footer: form.value.receipt_footer?.trim() || null,
  wash_rate: Number(form.value.wash_rate),
  debt_alert_days: Number(form.value.debt_alert_days),
  tank_deposit_amount: Number(form.value.tank_deposit_amount),
}));
const dirty = computed(() => !!form.value && Object.entries(payload.value).some(([k, v]) => v !== saved.value[k]));
const rateChanged = computed(() => valid.value && payload.value.wash_rate !== saved.value.wash_rate);

async function save() {
  saving.value = true;
  formError.value = '';
  try {
    saved.value = await api('/settings/company', { method: 'PATCH', body: payload.value });
    reset();
    notify.success(t('common.saved'));
  } catch (err) {
    formError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.company {
  padding: var(--sp-4);
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: var(--sp-6);
}
.section-title {
  font-size: var(--fs-md);
  font-weight: 600;
  margin: 0 0 var(--sp-3);
}
.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 var(--sp-3);
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--sp-2);
  margin-top: var(--sp-4);
}
.slip {
  border: 1px dashed var(--c-border);
  border-radius: var(--r-sm, 6px);
  padding: var(--sp-3);
  text-align: center;
  font-size: var(--fs-sm);
  line-height: 1.6;
  max-width: 300px;
}
.slip .shop {
  font-weight: 600;
  font-size: var(--fs-md);
}
.rule {
  border-top: 1px dashed var(--c-border);
  margin: var(--sp-2) 0;
}
@media (max-width: 900px) {
  .layout {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 600px) {
  .company {
    padding: var(--sp-3);
  }
  .grid-2 {
    grid-template-columns: 1fr;
    row-gap: var(--sp-3);
  }
}
</style>
