<template>
  <div ref="root" class="money-chart" role="img" :aria-label="label">
    <svg :width="width" :height="H" :viewBox="`0 0 ${width} ${H}`" @mousemove="hover" @mouseleave="active = null" @click="hover">
      <defs>
        <pattern :id="lossId" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="5" height="5" class="loss-bg" />
          <line x1="0" y1="0" x2="0" y2="5" class="loss-line" />
        </pattern>
      </defs>
      <g v-for="tk in ticks" :key="tk">
        <line :x1="PL" :x2="width - PR" :y1="y(tk)" :y2="y(tk)" :class="tk === 0 ? 'axis' : 'grid'" />
        <text :x="PL - 6" :y="y(tk) + 4" class="tick" text-anchor="end">{{ compact(tk) }}</text>
      </g>
      <rect v-if="active !== null" :x="PL + active * step" y="8" :width="step" :height="H - PB - 8" class="hl" />
      <!-- 30 days / a month: one bar a day (expense drawn narrower inside income), profit as a line -->
      <template v-if="dense">
        <g v-for="(d, i) in days" :key="d.date">
          <rect :x="midX(i) - wide / 2" :y="y(d.revenue)" :width="wide" :height="Math.max(y(0) - y(d.revenue), 0)" rx="2" class="inc soft" />
          <rect :x="midX(i) - wide / 4" :y="y(d.expenses)" :width="wide / 2" :height="Math.max(y(0) - y(d.expenses), 0)" rx="1.5" class="exp" />
          <template v-for="(v, k) in [d.revenue, d.expenses]" :key="k">
            <line v-if="v > scale.top" :x1="midX(i) - wide / 2 - 1" :x2="midX(i) + wide / 2 + 1" :y1="y(scale.top) + 7" :y2="y(scale.top) + 4" class="cut" />
          </template>
          <text v-if="i % labelStep === 0" :x="midX(i)" :y="H - 8" class="tick" text-anchor="middle">{{ d.date.slice(8, 10) }}/{{ d.date.slice(5, 7) }}</text>
        </g>
        <polyline :points="profitPoints" class="pro-line" />
        <!-- a loss day: a red dot where the line dips under 0 -->
        <template v-for="(d, i) in days" :key="`p${d.date}`">
          <circle v-if="d.profit < 0" :cx="midX(i)" :cy="y(d.profit)" r="3.5" class="loss-dot" />
        </template>
      </template>
      <g v-for="(d, i) in (dense ? [] : days)" :key="d.date">
        <rect :x="barX(i, 0)" :y="y(d.revenue)" :width="bw" :height="Math.max(y(0) - y(d.revenue), 0)" rx="2" class="inc" />
        <rect :x="barX(i, 1)" :y="y(d.expenses)" :width="bw" :height="Math.max(y(0) - y(d.expenses), 0)" rx="2" class="exp" />
        <!-- Profit is a bar too: up from 0 when money was made, down below 0 (red) when expenses were bigger -->
        <rect :x="barX(i, 2)" :y="y(Math.max(d.profit, 0))" :width="bw" :height="Math.abs(y(0) - y(d.profit))" rx="2" :class="d.profit < 0 ? 'loss' : 'pro'" />
        <!-- A bar cut at the top or bottom line (one day far bigger than the rest): a white break near its end -->
        <template v-for="(v, k) in [d.revenue, d.expenses, d.profit]" :key="k">
          <line v-if="v > scale.top || v < scale.bottom" :x1="barX(i, k) - 1" :x2="barX(i, k) + bw + 1" :y1="v > 0 ? y(scale.top) + 7 : y(scale.bottom) - 7" :y2="v > 0 ? y(scale.top) + 4 : y(scale.bottom) - 4" class="cut" />
        </template>
        <text v-if="i % labelStep === 0" :x="PL + i * step + step / 2" :y="H - 8" class="tick" text-anchor="middle">{{ d.date.slice(8, 10) }}/{{ d.date.slice(5, 7) }}</text>
      </g>
    </svg>
    <div v-if="active !== null" class="tip" :style="tipStyle">
      <div class="tip-date">{{ shortDate(days[active].date) }}</div>
      <div><span class="sw inc" />{{ labels.income }} <b class="num">{{ kip(days[active].revenue) }}</b></div>
      <div><span class="sw exp" />{{ labels.expense }} <b class="num">{{ kip(days[active].expenses) }}</b></div>
      <div><span class="sw" :class="days[active].profit < 0 ? 'loss' : 'pro'" />{{ labels.profit }} <b class="num" :class="{ neg: days[active].profit < 0 }">{{ kip(days[active].profit) }}</b></div>
    </div>
  </div>
</template>

<script setup>
// Income, expense and profit bars per day (profit below 0 for a loss); over 14 days one bar a day
// with the expense inside it and profit as a line. Plain SVG, no chart library.
// Width follows the card, so text keeps its size on every screen.
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { kip, shortDate } from '@/utils/format';

const props = defineProps({
  days: { type: Array, required: true }, // [{ date, revenue, expenses, profit }]
  labels: { type: Object, required: true }, // { income, expense, profit }
  label: { type: String, default: '' },
});

// one pattern id per chart, so two charts on a page never share it
const lossId = `mc-loss-${useId()}`;
const lossFill = `url(#${lossId})`;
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
const bw = computed(() => Math.max(2, Math.min(12, step.value * 0.26)));
// more than two weeks: three bars a day would run together, so one bar a day and a profit line
const dense = computed(() => props.days.length > 14);
const midX = (i) => PL + i * step.value + step.value / 2;
const wide = computed(() => Math.max(3, Math.min(18, step.value * 0.74)));
const profitPoints = computed(() => props.days.map((d, i) => `${midX(i)},${y(d.profit)}`).join(' '));
const barX = (i, k) => PL + i * step.value + step.value / 2 - 1.5 * bw.value + k * bw.value;
const labelStep = computed(() => Math.max(1, Math.ceil(props.days.length / Math.max(3, Math.floor((width.value - PL) / 56)))));

// A round top and bottom so the grid reads in plain numbers; the bottom goes below 0 only for a loss.
// One day far bigger than every other (a payroll day) would flatten the rest, so the scale stops at
// 1.5 × the next biggest day and that day's bars are cut (the tooltip keeps the real numbers).
const scale = computed(() => {
  const big = props.days.map((d) => Math.max(d.revenue, d.expenses, Math.abs(d.profit))).sort((a, b) => b - a);
  const cap = big.length > 2 && big[1] > 0 && big[0] > 2.5 * big[1] ? big[1] * 1.5 : Infinity;
  const hi = Math.min(cap, Math.max(0, ...props.days.flatMap((d) => [d.revenue, d.expenses, d.profit])));
  // the loss side takes at most a third of the height (half the top); a deeper loss is cut like a tall bar
  const lo = Math.max(-cap, hi > 0 ? -hi / 2 : -Infinity, Math.min(0, ...props.days.map((d) => d.profit)));
  const span = hi - lo || 6000; // no money at all: a plain 0–1K grid instead of fractions of a kip
  const raw = span / 6; // about 6 grid steps with the finer units below, so the top and bottom lines sit close to the bars
  const mag = 10 ** Math.floor(Math.log10(raw));
  const unit = [1, 1.5, 2, 2.5, 3, 5, 10].map((m) => m * mag).find((u) => u >= raw);
  return { top: Math.ceil(hi / unit) * unit || unit, bottom: Math.floor(lo / unit) * unit, unit };
});
const ticks = computed(() => {
  const out = [];
  for (let v = scale.value.bottom; v <= scale.value.top + 1e-6; v += scale.value.unit) out.push(Math.round(v));
  return out;
});
const y = (v) => {
  const { top, bottom } = scale.value;
  const c = Math.min(top, Math.max(bottom, v)); // a cut bar stops at the top or bottom line
  return 8 + ((top - c) / (top - bottom || 1)) * (H - PB - 8);
};

const compact = (v) => {
  const a = Math.abs(v);
  // two decimals at most, trimmed: steps of 250K read 0, 250K, 500K, 750K, 1M, 1.25M (never two ticks with the same label)
  if (a >= 1e6) return `${+(v / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${+(v / 1e3).toFixed(2)}K`;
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
  font-size: var(--fs-xs);
  /* a shade darker than muted text: thin anti-aliased SVG digits read lighter than HTML text */
  fill: #4b5870;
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
  fill: var(--c-chart-profit);
}
/* dense: income lighter so the expense bar inside it stands out */
.inc.soft {
  fill-opacity: 0.55;
}
.pro-line {
  fill: none;
  stroke: var(--c-chart-profit);
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.loss-dot {
  fill: var(--c-chart-loss);
  stroke: var(--c-surface, #fff);
  stroke-width: 1.5;
}
.loss {
  fill: v-bind(lossFill);
}
.loss-bg {
  fill: var(--c-chart-loss);
}
.loss-line {
  stroke: var(--c-chart-loss-stripe);
  stroke-width: 2;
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
}
.sw.loss {
  background: repeating-linear-gradient(45deg, var(--c-chart-loss) 0 3px, var(--c-chart-loss-stripe) 3px 5px);
}
.neg {
  color: var(--c-error);
}
.cut {
  stroke: var(--c-surface, #fff);
  stroke-width: 2.5;
}
</style>
