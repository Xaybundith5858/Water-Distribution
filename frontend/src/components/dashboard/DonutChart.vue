<template>
  <div class="donut-wrap">
    <svg viewBox="0 0 120 120" class="donut" role="img" :aria-label="label">
      <circle cx="60" cy="60" r="46" class="track" />
      <circle
        v-for="s in segments" :key="s.key" cx="60" cy="60" r="46" class="seg" :style="{ stroke: s.color }"
        :stroke-dasharray="`${s.len} ${C - s.len}`" :stroke-dashoffset="-s.offset" transform="rotate(-90 60 60)"
      />
      <text x="60" y="56" text-anchor="middle" class="center-lbl">{{ centerLabel }}</text>
      <text x="60" y="73" text-anchor="middle" class="center-val">{{ centerValue }}</text>
    </svg>
    <ul class="legend">
      <li v-for="s in rows" :key="s.key">
        <span class="sw" :style="{ background: s.color }" />
        <span class="name">{{ s.name }}</span>
        <span class="pct num">{{ s.pct }}%</span>
        <span class="amt num">{{ kip(s.value) }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup>
// Share of a whole in two or more parts; percentages are whole numbers that add up to 100
import { computed } from 'vue';
import { kip } from '@/utils/format';

const props = defineProps({
  items: { type: Array, required: true }, // [{ key, name, value, color }]
  centerLabel: { type: String, default: '' },
  centerValue: { type: String, default: '' },
  label: { type: String, default: '' },
});
const C = 2 * Math.PI * 46;
const total = computed(() => props.items.reduce((s, x) => s + x.value, 0));

// Largest-remainder rounding so the shown percentages always total 100
const rows = computed(() => {
  if (!total.value) return props.items.map((x) => ({ ...x, pct: 0 }));
  const raw = props.items.map((x) => (x.value * 100) / total.value);
  const pct = raw.map(Math.floor);
  let left = 100 - pct.reduce((s, p) => s + p, 0);
  raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { pct[i] += 1; left -= 1; } });
  return props.items.map((x, i) => ({ ...x, pct: pct[i] }));
});
const segments = computed(() => {
  let offset = 0;
  return props.items.filter((x) => x.value > 0).map((x) => {
    const len = (x.value / total.value) * C;
    const s = { key: x.key, color: x.color, len, offset };
    offset += len;
    return s;
  });
});
</script>

<style scoped>
.donut-wrap {
  display: flex;
  align-items: center;
  gap: var(--sp-5);
}
.donut {
  width: 132px;
  height: 132px;
  flex: none;
}
.track {
  fill: none;
  stroke: var(--c-divider);
  stroke-width: 14;
}
.seg {
  fill: none;
  stroke-width: 14;
}
.center-lbl {
  font-size: 10px;
  fill: var(--c-text-muted);
}
.center-val {
  font-size: 13px;
  font-weight: 600;
  fill: var(--c-text);
}
.legend {
  list-style: none;
  margin: 0;
  padding: 0;
  flex: 1;
  min-width: 0;
}
.legend li {
  display: grid;
  grid-template-columns: 10px minmax(0, 1fr) auto;
  grid-template-rows: auto auto;
  column-gap: var(--sp-2);
  padding: var(--sp-2) 0;
}
.legend li + li {
  border-top: 1px solid var(--c-divider);
}
.sw {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  align-self: center;
}
.name {
  font-size: var(--fs-sm);
}
.pct {
  font-size: var(--fs-sm);
  font-weight: 600;
}
.amt {
  grid-column: 2 / 4;
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  text-align: left;
}
@media (max-width: 400px) {
  .donut {
    width: 108px;
    height: 108px;
  }
  .donut-wrap {
    gap: var(--sp-4);
  }
}
</style>
