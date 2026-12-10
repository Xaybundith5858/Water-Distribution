<template>
  <div class="bar-chart" role="img" :aria-label="label">
    <div class="bars" :style="{ minWidth: `${items.length * 22}px` }">
      <div v-for="it in items" :key="it.key" class="bar" :class="{ empty: !it.value }" :title="`${it.label}: ${it.text}`">
        <span v-if="showValues" class="bar-val num">{{ it.value ? it.text : '' }}</span>
        <span class="bar-fill" :style="{ height: `${max ? Math.max((it.value / max) * 100, it.value ? 2 : 0) : 0}%` }" />
      </div>
    </div>
    <div class="labels" :style="{ minWidth: `${items.length * 22}px` }">
      <span v-for="(it, i) in items" :key="it.key">{{ i % step === 0 ? it.label : '' }}</span>
    </div>
  </div>
</template>

<script setup>
// Plain CSS bars (no chart library), one per item; values are labelled when there is room
import { computed } from 'vue';

const props = defineProps({
  items: { type: Array, required: true }, // [{ key, label, value, text }]
  label: { type: String, default: '' },
});
const max = computed(() => props.items.reduce((m, x) => Math.max(m, x.value), 0));
const showValues = computed(() => props.items.length <= 14);
// Thin out the date labels on long ranges so they never overlap
const step = computed(() => Math.max(1, Math.ceil(props.items.length / 14)));
</script>

<style scoped>
.bar-chart {
  overflow-x: auto;
}
.bars {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  height: 168px;
  border-bottom: 1px solid var(--c-border);
  padding-top: var(--sp-5);
}
.bar {
  flex: 1 1 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.bar-fill {
  display: block;
  width: 100%;
  max-width: 44px;
  background: var(--c-primary);
  opacity: 0.85;
  border-radius: 4px 4px 0 0;
}
.bar:hover .bar-fill {
  opacity: 1;
}
.bar-val {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  text-align: center;
  white-space: nowrap;
}
.labels {
  display: flex;
  gap: 6px;
}
.labels span {
  flex: 1 1 0;
  min-width: 0;
  text-align: center;
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  padding-top: var(--sp-1);
  white-space: nowrap;
  overflow: visible;
}
</style>
