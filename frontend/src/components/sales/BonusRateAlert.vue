<template>
  <!-- An agent at 0% gets no monthly free tanks and nothing else says so: set the rate here, without leaving the bill -->
  <v-alert type="warning" density="compact" class="bonus-rate">
    <b>{{ t('bonus.zeroTitle', { name: agent.name }) }}</b>
    <span class="d-block">{{ canSet ? t('bonus.zeroSub') : t('bonus.zeroAsk') }}</span>
    <div v-if="canSet" class="rate-row">
      <v-text-field
        v-model="rate"
        type="number"
        min="0"
        max="100"
        step="any"
        inputmode="decimal"
        suffix="%"
        density="compact"
        hide-details
        class="rate-input"
        :aria-label="t('customers.bonus')"
        :error="!valid"
        @keydown.enter.prevent.stop="save"
      />
      <v-btn color="warning" variant="flat" :loading="saving" :disabled="!valid" @click="save">{{ t('bonus.setRate') }}</v-btn>
    </div>
    <p v-if="error" class="text-error mb-0 mt-1" role="alert">{{ error }}</p>
  </v-alert>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { AGENT_BONUS_BP } from '@/utils/bonusRate';

const props = defineProps({ agent: { type: Object, required: true } }); // { id, name }
const emit = defineEmits(['saved']);
const { t } = useI18n();
const notify = useNotifyStore();
const toMessage = useApiError();
const canSet = useAuthStore().can('customers.manage');

const rate = ref(AGENT_BONUS_BP / 100);
const saving = ref(false);
const error = ref('');
const bp = computed(() => Math.round(Number(rate.value) * 100));
const valid = computed(() => bp.value > 0 && bp.value <= 10000);

watch(() => props.agent.id, () => {
  rate.value = AGENT_BONUS_BP / 100;
  error.value = '';
});

async function save() {
  if (!valid.value || saving.value) return;
  const { id, name } = props.agent;
  saving.value = true;
  error.value = '';
  try {
    await api(`/master/customers/${id}`, { method: 'PATCH', body: { bonus_bp: bp.value } });
    notify.success(t('bonus.rateSaved', { name, n: bp.value / 100 }));
    emit('saved', id);
  } catch (err) {
    if (props.agent.id === id) error.value = toMessage(err);
    else notify.error(`${name}: ${toMessage(err)}`);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.rate-row {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  margin-top: var(--sp-2);
}
.rate-input {
  max-width: 120px;
}
@media (max-width: 600px) {
  .rate-row > .v-btn {
    min-height: 44px;
  }
}
</style>
