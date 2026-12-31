<template>
  <div class="pay-amount">
    <v-btn-toggle v-if="!fullOnly" v-model="part" mandatory divided density="comfortable" variant="outlined" color="primary" class="pay-kind">
      <v-btn :value="false" prepend-icon="mdi-check-all">{{ t('pay.full') }}</v-btn>
      <v-btn :value="true" prepend-icon="mdi-call-split">{{ t('pay.part') }}</v-btn>
    </v-btn-toggle>
    <!-- Pay in full: the amount is the bill total and cannot be typed -->
    <v-text-field
      v-if="!part"
      :model-value="total == null ? '' : kip(total)"
      readonly
      :label="label"
      :suffix="t('common.kip')"
      prepend-inner-icon="mdi-lock-outline"
      :hint="t('pay.fullHint')"
      persistent-hint
      class="locked"
    />
    <KipField
      v-else
      v-model.number="amount"
      :label="label"
      :suffix="t('common.kip')"
      :hint="left != null ? t('pay.leftAfter', { amount: kip(left) }) : ''"
      persistent-hint
      :error-messages="errorMessages"
      autofocus
      class="part-field"
    />
  </div>
</template>

<script setup>
import KipField from '@/components/KipField.vue';
// Money taken against a bill. "Pay in full" locks the amount to the server-computed total, so it follows
// every change to the bill and cannot be mistyped; "Pay part" opens the field and shows what stays owed.
import { computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { kip } from '@/utils/format';

const props = defineProps({
  total: { type: Number, default: null },
  label: { type: String, default: '' },
  fullOnly: { type: Boolean, default: false }, // the walk-in customer cannot leave a debt
  errorMessages: { type: [String, Array], default: () => [] },
});
const amount = defineModel({ type: [Number, String], default: null });
const part = defineModel('part', { type: Boolean, default: false });
const { t } = useI18n();

const left = computed(() => (props.total != null && Number.isInteger(amount.value) && amount.value > 0 && amount.value < props.total ? props.total - amount.value : null));

watch([() => props.total, part], ([total, isPart], old) => {
  const wasPart = old?.[1];
  if (!isPart) amount.value = total;
  // Switching to part: start empty so the amount is typed on purpose, never left at the total
  else if (!wasPart) amount.value = null;
}, { immediate: true });
</script>

<style scoped>
.pay-kind {
  width: 100%;
  margin-bottom: var(--sp-3);
}
.pay-kind .v-btn {
  flex: 1 1 0;
}
.locked :deep(input) {
  font-weight: 600;
  color: var(--c-navy);
  font-variant-numeric: tabular-nums;
}
.locked :deep(.v-field) {
  background: var(--c-bg);
}
</style>
