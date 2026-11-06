<template>
  <v-dialog :model-value="modelValue" max-width="520" persistent @update:model-value="$emit('update:modelValue', $event)">
    <v-card>
      <v-card-title class="dlg-title">{{ t('opening.title') }}</v-card-title>
      <v-card-text class="pt-4">
        <v-alert type="info" variant="tonal" density="compact" class="mb-4">{{ t('opening.hint') }}</v-alert>
        <v-alert v-if="error" type="error" density="compact" class="mb-3">{{ error }}</v-alert>
        <v-autocomplete v-model="form.customer_id" :items="customerItems" item-title="label" item-value="id" :label="t('sales.customer')" />
        <div class="grid-2">
          <v-text-field v-model="form.sale_date" type="date" :label="t('opening.asOf')" :max="today" />
          <v-text-field v-model.number="form.amount" type="number" min="1" :label="t('opening.amount')" :suffix="t('common.kip')" />
        </div>
        <v-text-field v-model="form.note" :label="t('common.note')" />
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" :disabled="saving" @click="$emit('update:modelValue', false)">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :loading="saving" :disabled="!canSave" @click="save">{{ t('common.save') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
// Debt from before the system (ໜີ້ຍົກມາ): a bill without items, owed and paid like any bill, not revenue
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import { todayISO } from '@/utils/format';

const props = defineProps({ modelValue: { type: Boolean, default: false } });
const emit = defineEmits(['update:modelValue', 'saved']);
const { t } = useI18n();
const toMessage = useApiError();
const customers = useLookup('customers');
const customerItems = computed(() => customers.items.value.map((c) => ({ ...c, label: `${c.code} · ${c.name}` })));

const today = todayISO();
const form = reactive({});
const saving = ref(false);
const error = ref('');
watch(() => props.modelValue, (open) => {
  if (!open) return;
  Object.assign(form, { customer_id: null, sale_date: today, amount: null, note: '' });
  error.value = '';
});
const canSave = computed(() => form.customer_id && form.sale_date && Number.isInteger(form.amount) && form.amount > 0);

async function save() {
  saving.value = true;
  error.value = '';
  try {
    const sale = await api('/sales/opening', { method: 'POST', body: { ...form, note: form.note || undefined } });
    emit('update:modelValue', false);
    emit('saved', sale);
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 var(--sp-3);
}
@media (max-width: 600px) {
  .grid-2 {
    grid-template-columns: 1fr;
  }
}
</style>
