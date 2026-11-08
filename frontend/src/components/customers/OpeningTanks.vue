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
    <v-text-field
      v-if="depositRequired"
      :model-value="deposit"
      type="number"
      min="0"
      :label="t('tanks.depositHeld')"
      :suffix="t('common.kip')"
      :hint="rate ? t('tanks.depositAuto', { n: count, rate: kip(rate) }) : t('tanks.depositNoRate')"
      persistent-hint
      :error-messages="depositError"
      @update:model-value="setDeposit"
    />
  </div>
</template>

<script setup>
// Tanks a new retail customer already holds. For deposit customers the deposit follows
// tanks x the shop's deposit rate until it is typed by hand (someone who paid an older rate).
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
  typed.value = true;
  emit('update:deposit', v);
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
@media (max-width: 600px) {
  .opening {
    grid-template-columns: 1fr;
  }
}
</style>
