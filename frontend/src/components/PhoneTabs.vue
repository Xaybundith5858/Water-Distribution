<template>
  <!-- Phones: every tab visible as a 2-column grid, instead of a tab row that scrolls sideways -->
  <nav class="phone-tabs" role="tablist" :aria-label="label" @keydown="onTabKeys">
    <button
      v-for="it in items"
      :key="it.value"
      type="button"
      role="tab"
      :aria-selected="model === it.value"
      :tabindex="model === it.value ? 0 : -1"
      :class="{ on: model === it.value }"
      @click="model = it.value"
    >
      {{ it.title }}
    </button>
  </nav>
</template>

<script setup>
import { onTabKeys } from '@/utils/tabKeys';

const model = defineModel({ type: [String, Number], default: null });
defineProps({
  items: { type: Array, required: true }, // [{ value, title }]
  label: { type: String, default: '' },
});
</script>

<style scoped>
.phone-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--sp-1);
  padding: var(--sp-2);
}
.phone-tabs button {
  min-height: 44px;
  padding: var(--sp-2) var(--sp-3);
  border: 0;
  border-radius: var(--r-sm);
  background: var(--c-surface-2);
  font: inherit;
  font-size: var(--fs-md);
  line-height: 1.4;
  color: var(--c-text-muted);
  text-align: center;
  cursor: pointer;
}
/* an odd tab out takes the whole last row, so no tab sits alone in half a row */
.phone-tabs button:last-child:nth-child(odd) {
  grid-column: 1 / -1;
}
.phone-tabs button.on {
  background: var(--c-primary-soft);
  color: var(--c-primary-hover);
  font-weight: 600;
}
.phone-tabs button:focus-visible {
  outline: 2px solid var(--c-primary);
  outline-offset: -2px;
}
</style>
