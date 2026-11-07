<template>
  <div ref="root" class="money-chart" role="img" :aria-label="label">
    <svg :width="width" :height="H" :viewBox="`0 0 ${width} ${H}`" @mousemove="hover" @mouseleave="active = null" @click="hover">
      <g v-for="tk in ticks" :key="tk">
        <line :x1="PL" :x2="width - PR" :y1="y(tk)" :y2="y(tk)" :class="tk === 0 ? 'axis' : 'grid'" />
        <text :x="PL - 6" :y="y(tk) + 4" class="tick" text-anchor="end">{{ compact(tk) }}</text>
      </g>
      <rect v-if="active !== null" :x="PL + active * step" y="8" :width="step" :height="H - PB - 8" class="hl" />
      <g v-for="(d, i) in days" :key="d.date">
        <rect :x="barX(i, 0)" :y="y(d.revenue)" :width="bw" :height="Math.max(y(0) - y(d.revenue), 0)" rx="2" class="inc" />
        <rect :x="barX(i, 1)" :y="y(d.expenses)" :width="bw" :height="Math.max(y(0) - y(d.expenses), 0)" rx="2" class="exp" />
        <text v-if="i % labelStep === 0" :x="PL + i * step + step / 2" :y="H - 8" class="tick" text-anchor="middle">{{ d.date.slice(8, 10) }}/{{ d.date.slice(5, 7) }}</text>
      </g>
      <polyline :points="line" class="pro" />
      <circle v-for="(d, i) in dots" :key="`p${i}`" :cx="d.x" :cy="d.y" :r="active === i ? 4 : 2.5" class="pro-dot" :class="{ neg: d.v < 0 }" />
    </svg>
    <div v-if="active !== null" class="tip" :style="tipStyle">
      <div class="tip-date">{{ shortDate(days[active].date) }}</div>
      <div><span class="sw inc" />{{ labels.income }} <b class="num">{{ kip(days[active].revenue) }}</b></div>
      <div><span class="sw exp" />{{ labels.expense }} <b class="num">{{ kip(days[active].expenses) }}</b></div>
      <div><span class="sw pro" />{{ labels.profit }} <b class="num" :class="{ neg: days[active].profit < 0 }">{{ kip(days[active].profit) }}</b></div>
    </div>
  </div>
</template>

<script setup>
// Income and expense bars per day with the profit line on top; plain SVG, no chart library.
// Width follows the card, so text keeps its size on every screen.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { kip, shortDate } from '@/utils/format';

const props = defineProps({
  days: { type: Array, required: true }, // [{ date, revenue, expenses, profit }]
  labels: { type: Object, required: true }, // { income, expense, profit }
  label: { type: String, default: '' },
});

const H = 230;
const PL = 52;
const PR = 8;
const PB = 26;
const root = ref(null);
const width = ref(600);
const active = ref(null);
let ro;
onMounted(() => {
  ro = new ResizeObserver(([e]) => { width.value = Math.max(260, Math.floor(e.contentRect.width)); });
  ro.observe(root.value);
});
onBeforeUnmount(() => ro?.disconnect());

const step = computed(() => (width.value - PL - PR) / Math.max(props.days.length, 1));
const bw = computed(() => Math.max(2, Math.min(14, step.value * 0.34)));
const barX = (i, k) => PL + i * step.value + step.value / 2 - bw.value + k * bw.value;
const labelStep = computed(() => Math.max(1, Math.ceil(props.days.length / Math.max(3, Math.floor((width.value - PL) / 56)))));

// A round top and bottom so the grid reads in plain numbers; the bottom goes below 0 only for a loss
const scale = computed(() => {
  const hi = Math.max(0, ...props.days.flatMap((d) => [d.revenue, d.expenses, d.profit]));
  const lo = Math.min(0, ...props.days.map((d) => d.profit));
  const span = hi - lo || 1;
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const unit = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((u) => u >= raw);
  return { top: Math.ceil(hi / unit) * unit || unit, bottom: Math.floor(lo / unit) * unit, unit };
});
const ticks = computed(() => {
  const out = [];
  for (let v = scale.value.bottom; v <= scale.value.top + 1e-6; v += scale.value.unit) out.push(Math.round(v));
  return out;
});
const y = (v) => {
  const { top, bottom } = scale.value;
  return 8 + ((top - v) / (top - bottom || 1)) * (H - PB - 8);
};
const dots = computed(() => props.days.map((d, i) => ({ x: PL + i * step.value + step.value / 2, y: y(d.profit), v: d.profit })));
const line = computed(() => dots.value.map((d) => `${d.x},${d.y}`).join(' '));

const compact = (v) => {
  const a = Math.abs(v);
  if (a >= 1e6) return `${+(v / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${+(v / 1e3).toFixed(0)}K`;
  return String(v);
};

function hover(e) {
  const box = e.currentTarget.getBoundingClientRect();
  const i = Math.floor((e.clientX - box.left - PL) / step.value);
  active.value = i >= 0 && i < props.days.length ? i : null;
}
const tipStyle = computed(() => {
  const x = PL + active.value * step.value + step.value / 2;
  const left = x > width.value / 2 ? x - 196 : x + 12;
  return { left: `${Math.max(0, left)}px` };
});
</script>

<style scoped>
.money-chart {
  position: relative;
  width: 100%;
}
svg {
  display: block;
  touch-action: pan-y;
}
.grid {
  stroke: var(--c-divider);
}
.axis {
  stroke: var(--c-border-strong);
}
.tick {
  font-size: 11px;
  fill: var(--c-text-faint);
}
.hl {
  fill: var(--c-hover);
}
.inc {
  fill: var(--c-chart-income);
}
.exp {
  fill: var(--c-chart-expense);
}
.pro {
  fill: none;
  stroke: var(--c-chart-profit);
  stroke-width: 2;
  stroke-linejoin: round;
}
.pro-dot {
  fill: var(--c-surface);
  stroke: var(--c-chart-profit);
  stroke-width: 2;
}
.pro-dot.neg {
  stroke: var(--c-error);
}
.tip {
  position: absolute;
  top: 6px;
  width: 184px;
  background: var(--c-surface);
  border: 1px solid var(--c-border);
  border-radius: var(--r-sm);
  box-shadow: 0 4px 14px rgba(15, 27, 45, 0.08);
  padding: var(--sp-2) var(--sp-3);
  font-size: var(--fs-xs);
  pointer-events: none;
}
.tip > div {
  display: flex;
  align-items: center;
  gap: 6px;
  line-height: 1.7;
}
.tip b {
  margin-left: auto;
  font-weight: 600;
}
.tip-date {
  font-weight: 600;
  color: var(--c-text);
}
.sw {
  width: 9px;
  height: 9px;
  border-radius: 2px;
  flex: none;
}
.sw.inc {
  background: var(--c-chart-income);
}
.sw.exp {
  background: var(--c-chart-expense);
}
.sw.pro {
  background: var(--c-chart-profit);
  height: 2px;
}
.neg {
  color: var(--c-error);
}
</style>
