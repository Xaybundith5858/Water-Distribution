<template>
  <v-chip :color="color" size="small" variant="tonal" label>{{ t(`status.${value}`) }}</v-chip>
</template>

<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps({ value: { type: String, required: true } });
const { t } = useI18n();

const COLORS = {
  PAID: 'success', ACTIVE: 'success', COMPLETED: 'success', OPEN: 'primary',
  PARTIAL: 'warning', UNPAID: 'error', VOID: 'grey', CLOSED: 'grey',
};
const color = computed(() => COLORS[props.value] || 'grey');
</script>
