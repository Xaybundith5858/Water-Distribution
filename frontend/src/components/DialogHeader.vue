<template>
  <div ref="root" class="dlg-head">
    <span v-if="icon" class="dlg-ic" :class="`tone-${tone}`"><v-icon :icon="icon" size="20" /></span>
    <div class="dlg-head-text">
      <div class="dlg-head-title">{{ title }}<span v-if="$slots.default" class="dlg-head-extra"><slot /></span></div>
      <div v-if="subtitle" class="dlg-head-sub">{{ subtitle }}</div>
    </div>
    <v-btn v-if="closable" :icon="ICON.close" variant="text" size="small" class="dlg-x" :aria-label="t('common.close')" :disabled="disabled" @click="$emit('close')" />
  </div>
</template>

<script setup>
// Top of every dialog: subject icon, title, one line on what saving does, and a close button
// Esc: form dialogs are persistent so a stray key never loses typed work, but a dialog nothing was
// typed or picked in yet closes on Esc like any other (only when it is the top overlay, not under a menu).
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ICON } from '@/utils/icons';

const props = defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  icon: { type: String, default: '' },
  tone: { type: String, default: 'primary' }, // primary | error | warning
  closable: { type: Boolean, default: true },
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['close']);
const { t } = useI18n();

const root = ref(null);
let box = null;
let touched = false;
let watcher = null; // dialogs stay mounted between opens: a closed dialog starts untouched again
const markKey = (e) => { if (!['Escape', 'Tab', 'Shift'].includes(e.key)) touched = true; };
const markPick = (e) => { if (e.target.closest('.v-field, .v-btn-toggle, .v-selection-control, .v-btn:not(.dlg-x)')) touched = true; };
function onEsc(e) {
  if (e.key !== 'Escape' || touched || !props.closable || props.disabled || !box) return;
  const open = [...document.querySelectorAll('.v-overlay--active')];
  if (open[open.length - 1] !== box.closest('.v-overlay')) return;
  e.stopPropagation();
  e.preventDefault();
  emit('close');
}
onMounted(() => {
  box = root.value?.closest('.v-overlay__content');
  if (!box) return;
  box.addEventListener('keydown', markKey, true);
  box.addEventListener('pointerdown', markPick, true);
  window.addEventListener('keydown', onEsc, true);
  const overlay = box.closest('.v-overlay');
  watcher = new MutationObserver(() => { if (!overlay.classList.contains('v-overlay--active')) touched = false; });
  watcher.observe(overlay, { attributes: true, attributeFilter: ['class'] });
});
onBeforeUnmount(() => {
  box?.removeEventListener('keydown', markKey, true);
  box?.removeEventListener('pointerdown', markPick, true);
  window.removeEventListener('keydown', onEsc, true);
  watcher?.disconnect();
});
</script>

<style scoped>
.dlg-head {
  display: flex;
  align-items: flex-start;
  gap: var(--sp-3);
  padding: var(--sp-4) var(--sp-4) var(--sp-3) var(--sp-6);
  border-bottom: 1px solid var(--c-divider);
}
.dlg-ic {
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: var(--r-sm);
  display: grid;
  place-items: center;
  margin-top: 2px;
}
.tone-primary { background: var(--c-primary-soft); color: var(--c-primary); }
.tone-error { background: var(--c-error-soft); color: var(--c-error); }
.tone-warning { background: var(--c-warning-soft); color: var(--c-warning); }
.dlg-head-text {
  flex: 1 1 auto;
  min-width: 0;
  padding-top: 2px;
}
.dlg-head-title {
  font-size: var(--fs-lg);
  font-weight: 600;
  color: var(--c-navy);
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.dlg-head-extra {
  display: inline-flex;
  gap: var(--sp-2);
  margin-left: var(--sp-3);
  vertical-align: 2px;
}
.dlg-head-sub {
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
  line-height: 1.5;
}
.dlg-x {
  flex: none;
  color: var(--c-text-muted);
}
</style>
