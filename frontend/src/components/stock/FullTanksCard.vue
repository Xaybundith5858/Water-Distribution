<template>
  <!-- The plant's own tanks at the plant: full and ready to go vs empty, set by a count now and then -->
  <div class="full-strip">
    <ErrorState v-if="error" :message="error" class="w-100" @retry="load()" />
    <template v-else-if="data">
      <div class="cell">
        <span class="label">{{ t('fullTanks.ready') }}</span>
        <span v-if="data.full.counted" class="value num" :class="{ 'text-error': data.full.qty < 0 }">{{ qty(data.full.qty) }}</span>
        <span v-else class="value muted">{{ t('fullTanks.notCounted') }}</span>
        <span class="sub text-muted">{{ data.full.counted ? t('fullTanks.lastCount', { date: shortDateTime(data.full.last_count) }) : t('fullTanks.countFirst') }}</span>
      </div>
      <div class="cell">
        <span class="label">{{ t('fullTanks.empty') }}</span>
        <span class="value num" :class="{ 'text-error': data.empty_at_plant < 0 }">{{ data.empty_at_plant == null ? '—' : qty(data.empty_at_plant) }}</span>
        <span v-if="data.empty_at_plant < 0" class="sub text-error">{{ t('prep.emptyNeg') }}</span>
        <span v-else class="sub text-muted">{{ data.at_plant == null ? t('delivery.poolNotCounted') : t('fullTanks.atPlant', { n: qty(data.at_plant) }) }}</span>
      </div>
      <div class="cell action">
        <v-btn v-if="auth.can('stock.manage')" variant="tonal" color="primary" :prepend-icon="ICON.count" @click="openCount">{{ t('fullTanks.count') }}</v-btn>
      </div>
    </template>

    <!-- two fields: a compact dialog on a phone too (full screen left it mostly empty) -->
    <v-dialog v-model="countOpen" max-width="440" persistent>
      <v-card>
        <DialogHeader :title="t('fullTanks.count')" :subtitle="t('fullTanks.countSub')" :icon="ICON.count" :disabled="saving" @close="countOpen = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="saveError" type="error" density="compact" class="mb-3">{{ saveError }}</v-alert>
          <!-- the system figure stays in view above the field (as a field hint an error message replaced it) -->
          <p v-if="data?.full?.counted" class="text-muted text-caption mb-2">{{ t('fullTanks.nowHint', { n: qty(data.full.qty) }) }}</p>
          <v-text-field v-model.number="form.counted" type="number" min="0" inputmode="numeric" :label="req(t('fullTanks.counted'))" :suffix="t('intake.tanks')" :error-messages="check.msg('counted')" autofocus @keydown.enter.prevent="!saving && check.submit(save)" class="mb-3" />
          <v-text-field v-model="form.note" :label="t('common.note')" @keydown.enter.prevent="!saving && check.submit(save)" />
          <p v-if="data?.at_plant != null" class="text-muted text-caption mb-1">{{ t('fullTanks.maxHint', { n: qty(Math.max(0, data.at_plant)) }) }}</p>
          <p v-if="preview" class="preview">{{ preview }}</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="countOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(save)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { useFormCheck, wholeNumber } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import { qty, req, shortDateTime } from '@/utils/format';

const emit = defineEmits(['changed']);
const { t } = useI18n();
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();

const data = ref(null);
const error = ref('');
async function load() {
  error.value = '';
  try {
    data.value = await api('/tank-stock');
  } catch (err) {
    error.value = toMessage(err);
  }
}
onMounted(load);

const countOpen = ref(false);
const saving = ref(false);
const saveError = ref('');
const form = reactive({ counted: null, note: '' });
function openCount() {
  Object.assign(form, { counted: null, note: '' });
  saveError.value = '';
  check.reset();
  countOpen.value = true;
}
const preview = computed(() => (data.value?.full.counted && Number.isInteger(form.counted) && form.counted >= 0
  ? t('stock.preview', { from: qty(data.value.full.qty), to: qty(form.counted), diff: `${form.counted - data.value.full.qty > 0 ? '+' : ''}${qty(form.counted - data.value.full.qty)}` })
  : ''));
const check = useFormCheck(() => ({
  counted: wholeNumber(form.counted, { min: 0, max: 100000 })
    || (data.value?.at_plant != null && form.counted > data.value.at_plant && { text: t('errors.FULL_OVER_PLANT', { at_plant: qty(Math.max(0, data.value.at_plant)) }) }),
}));
async function save() {
  saving.value = true;
  saveError.value = '';
  try {
    data.value = await api('/tank-stock/count', { method: 'POST', body: { counted: form.counted, note: form.note.trim() || undefined } });
    countOpen.value = false;
    notify.success(t('common.savedCount', { n: qty(form.counted) }));
    emit('changed');
  } catch (err) {
    saveError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}

defineExpose({ load });
</script>

<style scoped>
.full-strip {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-4);
  align-items: center;
  padding: var(--sp-3) var(--sp-4);
  border-bottom: 1px solid var(--c-border);
}
.cell {
  display: flex;
  flex-direction: column;
  min-width: 160px;
}
.cell.action {
  margin-left: auto;
}
.label {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.value {
  text-align: left;
  font-size: 1.5rem;
  font-weight: 700;
  color: var(--c-navy);
  line-height: 1.3;
}
.value.muted {
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--c-warning, #b26a00);
}
.sub {
  font-size: var(--fs-xs);
}
.preview {
  font-size: var(--fs-sm);
  font-weight: 600;
  margin: var(--sp-2) 0 0;
}
@media (max-width: 600px) {
  .cell.action {
    margin-left: 0;
    width: 100%;
  }
}
</style>
