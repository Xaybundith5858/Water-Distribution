<template>
  <div v-if="tanks" class="tank-swap">
    <div class="swap-row">
      <v-icon icon="mdi-water-outline" size="20" class="swap-icon" />
      <div class="swap-text">
        <div>{{ t('tanks.swapLine', { out: tanks.out, back: tanks.returned }) }}</div>
        <div class="text-muted held">{{ t('tanks.heldLine', { before: tanks.held_before, after: tanks.held_after }) }}</div>
      </div>
      <v-text-field
        :model-value="typed ?? modelValue ?? tanks.returned"
        type="number"
        min="0"
        :max="tanks.held_before"
        inputmode="numeric"
        :label="t('tanks.returned')"
        density="compact"
        hide-details="auto"
        :error-messages="over ? t('tanks.overHeldShort', { n: tanks.held_before }) : ''"
        class="back-input"
        @update:model-value="set"
      />
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

// Plant tanks on a bill: how many go out, empties back and what the customer then holds (the deposit is a
// line in the bill totals).
// v-model is tanks_returned: null means the default (swap up to what they hold), worked out by the server.
// Empties back cannot be more than the customer held before this bill: such a number stays in the box in red,
// is not sent (the bill would be refused), and `invalid` tells the form to hold the save.
const props = defineProps({ modelValue: { type: Number, default: null }, tanks: { type: Object, default: null } });
const emit = defineEmits(['update:modelValue', 'update:invalid']);
const { t } = useI18n();
const typed = ref(null);
const over = computed(() => Number.isInteger(typed.value) && !!props.tanks && typed.value > props.tanks.held_before);

function set(v) {
  const n = Number(v);
  const value = v === '' || v === null || !Number.isInteger(n) || n < 0 ? null : n;
  typed.value = value;
  if (!over.value) emit('update:modelValue', value);
  emit('update:invalid', over.value);
}
// The form was reset (or another customer picked): forget what was typed
watch(() => props.modelValue, (v) => { if (v === null && !over.value) typed.value = null; });
watch(over, (v) => emit('update:invalid', v));
onBeforeUnmount(() => emit('update:invalid', false));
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
