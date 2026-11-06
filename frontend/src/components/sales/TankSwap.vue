<template>
  <div v-if="tanks" class="tank-swap">
    <div class="swap-row">
      <v-icon icon="mdi-water-outline" size="20" class="swap-icon" />
      <div class="swap-text">
        <div>{{ t('tanks.swapLine', { out: tanks.out, back: tanks.returned }) }}</div>
        <div class="text-muted held">{{ t('tanks.heldLine', { before: tanks.held_before, after: tanks.held_after }) }}</div>
      </div>
      <v-text-field
        :model-value="modelValue ?? tanks.returned"
        type="number"
        min="0"
        inputmode="numeric"
        :label="t('tanks.returned')"
        density="compact"
        hide-details
        class="back-input"
        @update:model-value="set"
      />
    </div>
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n';

// Plant tanks on a bill: how many go out, empties back and what the customer then holds (the deposit is a
// line in the bill totals).
// v-model is tanks_returned: null means the default (swap up to what they hold), worked out by the server.
defineProps({ modelValue: { type: Number, default: null }, tanks: { type: Object, default: null } });
const emit = defineEmits(['update:modelValue']);
const { t } = useI18n();

function set(v) {
  const n = Number(v);
  emit('update:modelValue', v === '' || v === null || !Number.isInteger(n) || n < 0 ? null : n);
}
</script>

<style scoped>
.tank-swap {
  margin: var(--sp-3) 0;
  padding: var(--sp-3) var(--sp-4);
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
}
.swap-row {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  flex-wrap: wrap;
}
.swap-icon {
  color: var(--c-primary);
}
.swap-text {
  flex: 1 1 180px;
  min-width: 0;
  font-size: var(--fs-sm);
}
.held {
  font-size: var(--fs-xs);
}
.back-input {
  flex: 0 0 150px;
}
</style>
