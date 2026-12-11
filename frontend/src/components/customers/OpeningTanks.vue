<template>
  <div v-if="category === 'RETAIL'" class="opening">
    <v-text-field
      :model-value="tanks"
      type="number"
      min="0"
      :label="t('tanks.openingTanks')"
      :suffix="t('tanks.qty')"
      :hint="t('tanks.openingHint')"
      persistent-hint
      :error-messages="tanksError"
      @update:model-value="setTanks"
    />
    <KipField
      v-if="depositRequired"
      :model-value="deposit"
      :label="t('tanks.depositHeld')"
      :suffix="t('common.kip')"
      :readonly="locked"
      :class="{ locked }"
      :prepend-inner-icon="locked ? 'mdi-lock-outline' : undefined"
      :hint="!rate ? t('tanks.depositNoRate') : locked ? t('tanks.depositLocked', { n: count, rate: kip(rate) }) : t('tanks.depositManual', { rate: kip(rate) })"
      persistent-hint
      :error-messages="depositError"
      @update:model-value="setDeposit"
    >
      <template v-if="rate" #append-inner>
        <v-btn v-if="locked" icon="mdi-pencil-outline" size="small" density="comfortable" variant="tonal" color="primary" :aria-label="t('tanks.editDeposit')" :title="t('tanks.editDeposit')" @click="typed = true" />
        <v-btn v-else icon="mdi-restore" size="small" density="comfortable" variant="text" :aria-label="t('tanks.autoDeposit')" :title="t('tanks.autoDeposit')" @click="useRate" />
      </template>
    </KipField>
  </div>
</template>

<script setup>
import KipField from '@/components/KipField.vue';
// Tanks a new retail customer already holds. For deposit customers the deposit is locked to
// tanks x the shop's deposit rate; "edit" unlocks it for someone who paid an older rate.
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { kip } from '@/utils/format';

const props = defineProps({
  category: { type: String, default: null },
  depositRequired: { type: Boolean, default: false },
  tanks: { type: [Number, String], default: null },
  deposit: { type: [Number, String], default: null },
  tanksError: { type: [String, Array], default: () => [] },
  depositError: { type: [String, Array], default: () => [] },
});
const emit = defineEmits(['update:tanks', 'update:deposit']);
const { t } = useI18n();

const rate = ref(0);
api('/company').then((c) => { rate.value = c.tank_deposit_amount || 0; follow(); }).catch(() => {});

const typed = ref(false);
// Locked while it follows the rate; without a rate there is nothing to follow and it stays open
const locked = computed(() => !!rate.value && !typed.value);
const count = computed(() => {
  const n = Number(props.tanks);
  return Number.isInteger(n) && n > 0 ? n : 0;
});

function follow() {
  if (typed.value) return;
  emit('update:deposit', props.depositRequired && count.value ? count.value * rate.value : null);
}
function setTanks(v) {
  emit('update:tanks', v);
}
function setDeposit(v) {
  if (!locked.value) emit('update:deposit', v);
}
function useRate() {
  typed.value = false;
  follow();
}

watch(() => props.tanks, follow);
watch(() => props.depositRequired, (on) => {
  if (!on) typed.value = false;
  follow();
});
// Agents use their own tanks: nothing is sent for them
watch(() => props.category, (c) => {
  if (c === 'RETAIL') return;
  typed.value = false;
  emit('update:tanks', null);
  emit('update:deposit', null);
});
</script>

<style scoped>
.opening {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 var(--sp-3);
  margin-bottom: var(--sp-4);
}
.locked :deep(.v-field) {
  background: var(--c-bg);
}
@media (max-width: 600px) {
  .opening {
    grid-template-columns: 1fr;
  }
}
</style>
