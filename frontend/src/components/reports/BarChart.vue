<template>
  <div class="bar-chart" :class="{ many: items.length > 60 }" role="img" :aria-label="label">
    <div class="axis" aria-hidden="true">
      <span v-for="tk in ticks" :key="tk" :style="{ bottom: `${(tk / top) * 100}%` }">{{ compact(tk) }}</span>
    </div>
    <div ref="root" class="plot">
      <div class="bars" :style="{ minWidth: `${items.length * 22}px` }">
        <i v-for="tk in ticks" :key="`g${tk}`" class="grid" :style="{ bottom: `${(tk / top) * 100}%` }" />
        <div v-for="it in items" :key="it.key" class="bar" :class="{ empty: !it.value }" :title="`${it.label}: ${it.text}`">
          <span v-if="showValues" class="bar-val num">{{ it.value ? it.text : '' }}</span>
          <span class="bar-fill" :style="{ height: `${top ? Math.max((it.value / top) * 100, it.value ? 2 : 0) : 0}%` }" />
        </div>
      </div>
      <div class="labels" :style="{ minWidth: `${items.length * 22}px` }">
        <span v-for="(it, i) in items" :key="it.key">{{ i % step === 0 ? it.label : '' }}</span>
      </div>
    </div>
  </div>
</template>

<script setup>
// Plain CSS bars (no chart library), one per item; values are labelled when there is room
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { printing } from './reportTools';

const props = defineProps({
  items: { type: Array, required: true }, // [{ key, label, value, text }]
  label: { type: String, default: '' },
});
const max = computed(() => props.items.reduce((m, x) => Math.max(m, x.value), 0));
// Axis: the top is the next round number above the highest bar, with 4 steps (e.g. 4.3M -> 0, 1.25M ... 5M)
const top = computed(() => {
  if (!max.value) return 0;
  const raw = max.value / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const unit = [1, 1.25, 1.5, 2, 2.5, 3, 5, 10].map((u) => u * mag).find((u) => u >= raw);
  return unit * 4;
});
const ticks = computed(() => (top.value ? [0, 1, 2, 3, 4].map((i) => (top.value / 4) * i) : []));
function compact(v) {
  if (v >= 1e6) return `${+(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${+(v / 1e3).toFixed(1)}K`;
  return String(Math.round(v));
}
// What fits depends on the width each bar gets (a phone shows 10 days in ~300px), so measure it
const root = ref(null);
const width = ref(0);
let ro;
onMounted(() => {
  ro = new ResizeObserver(([e]) => { width.value = e.contentRect.width; });
  ro.observe(root.value);
});
onBeforeUnmount(() => ro?.disconnect());
// on paper the plot is about 600px wide (A4) and never scrolls, whatever the screen was
const PAPER = 600;
const slot = computed(() => {
  if (!props.items.length) return 0;
  return (printing.value ? PAPER : Math.max(width.value, props.items.length * 22)) / props.items.length;
});
const widest = computed(() => props.items.reduce((m, x) => Math.max(m, (x.text || '').length), 0));
// a value label needs about 7px per digit; hidden values stay in each bar's tooltip
const showValues = computed(() => props.items.length <= 14 && slot.value >= widest.value * 7 + 6);
// date labels (DD/MM, about 40px) are thinned out so they never overlap
const step = computed(() => Math.max(1, Math.ceil(46 / (slot.value || 46)), Math.ceil(props.items.length / 14)));
</script>

<style scoped>
.bar-chart {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  column-gap: var(--sp-2);
}
.axis {
  position: relative;
  height: 168px;
  margin-top: var(--sp-5);
  min-width: 34px;
}
.axis span {
  position: absolute;
  right: 0;
  transform: translateY(50%);
  font-size: var(--fs-xs);
  color: #4b5870;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.plot {
  overflow-x: auto;
  overflow-y: hidden;
  min-width: 0;
  padding-top: var(--sp-5);
}
.grid {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px dashed var(--c-border);
  pointer-events: none;
}
.bars {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 6px;
  height: 168px;
  border-bottom: 1px solid var(--c-border);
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
/* a date label is wider than a narrow bar: the end ones lean inward so the plot edge never cuts them */
.labels span:last-child {
  display: flex;
  justify-content: flex-end; /* overflow goes left, into the plot */
}
.labels span:first-child {
  text-align: start;
}
/* paper cannot scroll: all bars share its width, or the last days are cut off */
@media print {
  .plot {
    overflow: visible;
  }
  .bars,
  .labels {
    min-width: 0 !important;
    gap: 3px;
  }
  .many .bars,
  .many .labels {
    gap: 0;
  }
}
</style>
