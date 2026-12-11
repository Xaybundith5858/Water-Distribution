<template>
  <div class="share-list">
    <div v-for="it in rows" :key="it.key" class="share">
      <div class="share-row">
        <span class="share-label">{{ it.label }}</span>
        <span class="num share-val">{{ it.text }}<span class="pct"> · {{ it.pct }}%</span></span>
      </div>
      <div class="track"><span :style="{ width: `${it.pct}%` }" :class="`tone-${it.tone || tone}`" /></div>
    </div>
  </div>
</template>

<script setup>
// Each item's part of the total as a bar. Percent is for display only, rounded to whole numbers.
import { computed } from 'vue';

const props = defineProps({
  items: { type: Array, required: true }, // [{ key, label, value, text, tone? }] (tone per item overrides the list tone)
  tone: { type: String, default: 'primary' },
});
const rows = computed(() => {
  const total = props.items.reduce((s, x) => s + x.value, 0);
  return props.items.map((x) => ({ ...x, pct: total ? Math.round((x.value * 100) / total) : 0 }));
});
</script>

<style scoped>
.share + .share {
  margin-top: var(--sp-3);
}
.share-row {
  display: flex;
  justify-content: space-between;
  gap: var(--sp-3);
  font-size: var(--fs-sm);
  margin-bottom: var(--sp-1);
}
.share-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.share-val {
  font-weight: 600;
  color: var(--c-navy);
}
.pct {
  font-weight: 400;
  color: var(--c-text-muted);
}
.track {
  height: 8px;
  border-radius: 99px;
  background: var(--c-divider);
  overflow: hidden;
}
.track span {
  display: block;
  height: 100%;
  border-radius: 99px;
}
.tone-primary { background: var(--c-primary); }
.tone-error { background: var(--c-error); }
.tone-warning { background: var(--c-warning); }
.tone-caution { background: color-mix(in srgb, var(--c-warning) 50%, #fff); }
.tone-muted { background: #9aa6b8; }
</style>
