<template>
  <div ref="root" class="bar-chart" role="img" :aria-label="label">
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
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

const props = defineProps({
  items: { type: Array, required: true }, // [{ key, label, value, text }]
  label: { type: String, default: '' },
});
const max = computed(() => props.items.reduce((m, x) => Math.max(m, x.value), 0));
// What fits depends on the width each bar gets (a phone shows 10 days in ~300px), so measure it
const root = ref(null);
const width = ref(0);
let ro;
onMounted(() => {
  ro = new ResizeObserver(([e]) => { width.value = e.contentRect.width; });
  ro.observe(root.value);
});
onBeforeUnmount(() => ro?.disconnect());
const slot = computed(() => (props.items.length ? Math.max(width.value, props.items.length * 22) / props.items.length : 0));
const widest = computed(() => props.items.reduce((m, x) => Math.max(m, (x.text || '').length), 0));
// a value label needs about 7px per digit; hidden values stay in each bar's tooltip
const showValues = computed(() => props.items.length <= 14 && slot.value >= widest.value * 7 + 6);
// date labels (DD/MM, about 40px) are thinned out so they never overlap
const step = computed(() => Math.max(1, Math.ceil(46 / (slot.value || 46)), Math.ceil(props.items.length / 14)));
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
