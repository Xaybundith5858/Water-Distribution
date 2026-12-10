<template>
  <span class="status" :class="tone">{{ text || t(`status.${value}`) }}</span>
</template>

<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps({ value: { type: String, required: true }, text: { type: String, default: '' } }); // text: a page's own word for the same tone
const { t } = useI18n();

const TONES = {
  PAID: 'ok', ACTIVE: 'ok', COMPLETED: 'ok', OPEN: 'info',
  PARTIAL: 'warn', UNPAID: 'bad', VOID: 'muted', CLOSED: 'muted',
  PENDING: 'info', DELIVERED: 'ok', SKIPPED: 'warn', CARRIED: 'muted',
};
const tone = computed(() => TONES[props.value] || 'muted');
</script>

<style scoped>
.status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 1px 10px 1px 8px;
  border-radius: 99px;
  font-size: var(--fs-xs);
  font-weight: 500;
  line-height: 1.7;
  white-space: nowrap;
}
.status::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.ok { background: var(--c-success-soft); color: var(--c-success-strong); }
.info { background: var(--c-info-soft); color: var(--c-info); }
.warn { background: var(--c-warning-soft); color: var(--c-warning-strong); }
.bad { background: var(--c-error-soft); color: var(--c-error-strong); }
.muted { background: var(--c-hover); color: var(--c-text-muted); }
</style>
