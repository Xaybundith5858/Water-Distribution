<template>
  <component :is="to ? 'router-link' : 'div'" :to="to" class="kpi" :class="{ alert, link: !!to }">
    <div class="kpi-top">
      <span class="kpi-label">
        <span class="kpi-label-text">{{ label }}</span>
        <!-- Where the figure comes from; a tap opens it without following the card's link -->
        <v-tooltip v-if="hint" :text="hint" location="top" max-width="300" v-bind="tapTip">
          <template #activator="{ props: tip }">
            <v-icon v-bind="tip" icon="mdi-information-outline" size="14" class="kpi-hint" :aria-label="hint" tabindex="0" @click.prevent.stop />
          </template>
        </v-tooltip>
      </span>
      <span v-if="icon" class="kpi-ic" :class="`tone-${tone}`"><v-icon :icon="icon" size="17" /></span>
    </div>
    <div class="kpi-val" :class="{ zero: empty }">
      <!-- nothing yet is a grey 0, not a dash: a dash reads as "minus" or "missing" -->
      {{ empty && (value === '' || value == null) ? 0 : value }}<small v-if="unit">{{ unit }}</small>
    </div>
    <div class="kpi-sub"><slot /></div>
  </component>
</template>

<script setup>
import { tapTip } from '@/utils/tapTip';
// One headline figure. `empty` greys the figure out (a 0 that is "nothing yet", not a warning).
defineProps({
  label: { type: String, required: true },
  value: { type: [String, Number], default: '' },
  unit: { type: String, default: '' },
  icon: { type: String, default: '' },
  tone: { type: String, default: 'primary' }, // primary | info | success | warning | error
  empty: { type: Boolean, default: false },
  alert: { type: Boolean, default: false },
  to: { type: [String, Object], default: null },
  hint: { type: String, default: '' },
});
</script>

<style scoped>
.kpi {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: var(--sp-4) var(--sp-5);
  background: var(--c-surface);
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
  color: inherit;
  text-decoration: none;
}
.kpi.link:hover {
  border-color: var(--c-border-strong);
  background: #fcfdfe;
}
.kpi.link:focus-visible {
  outline: 2px solid var(--c-primary);
  outline-offset: 2px;
}
.kpi-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2);
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
}
/* the text takes the ellipsis; the ⓘ stays outside the clipped box so its tap area and focus ring are whole */
.kpi-label {
  display: inline-flex;
  align-items: center;
  min-width: 0;
}
.kpi-label-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kpi-ic {
  flex-shrink: 0;
  width: 30px;
  height: 30px;
  border-radius: var(--r-sm);
  display: grid;
  place-items: center;
}
.tone-primary { background: var(--c-primary-soft); color: var(--c-primary); }
.tone-info { background: var(--c-info-soft); color: var(--c-info); }
.tone-success { background: var(--c-success-soft); color: var(--c-success); }
.tone-warning { background: var(--c-warning-soft); color: var(--c-warning); }
.tone-error { background: var(--c-error-soft); color: var(--c-error); }
.kpi-val {
  margin-top: var(--sp-2);
  font-size: var(--fs-kpi);
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--c-navy);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.kpi-val small {
  margin-left: var(--sp-1);
  font-size: var(--fs-sm);
  font-weight: 500;
  letter-spacing: 0;
  color: var(--c-text-muted);
}
.kpi-val.zero {
  color: var(--c-text-muted);
}
.alert {
  border-color: #f1d3cf;
}
.alert .kpi-val:not(.zero) {
  color: var(--c-error);
}
.kpi-hint {
  /* 14px icon, 32px tap area: the padding is taken back by the negative margin so the line does not move */
  box-sizing: content-box;
  padding: 9px;
  margin: -9px -9px -9px -7px;
  vertical-align: -2px;
  color: var(--c-text-muted);
  cursor: help;
}
@media (max-width: 599px) {
  .kpi-hint { padding: 13px; margin: -13px -13px -13px -11px; } /* 40px to tap on phones */
}
.kpi-sub {
  margin-top: var(--sp-1);
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  line-height: 1.5;
  min-height: 1.5em;
}
.kpi-sub :deep(.up) { color: var(--c-success); font-weight: 500; }
.kpi-sub :deep(.down) { color: var(--c-error); font-weight: 500; }
.kpi-sub :deep(.warn) { color: var(--c-warning); font-weight: 500; }
@media (max-width: 600px) {
  .kpi {
    padding: var(--sp-3) var(--sp-4);
  }
  .kpi-val {
    font-size: var(--fs-lg);
  }
  .kpi-ic {
    display: none;
  }
}
</style>
