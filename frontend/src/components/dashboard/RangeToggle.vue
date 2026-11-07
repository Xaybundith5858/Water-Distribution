<template>
  <v-btn-toggle :model-value="modelValue" mandatory density="compact" variant="outlined" divided class="seg" @update:model-value="$emit('update:modelValue', $event)">
    <v-btn v-for="r in ['7', '30', 'month']" :key="r" :value="r" size="small">{{ t(`dashboard.range.${r}`) }}</v-btn>
  </v-btn-toggle>
</template>

<script setup>
// 7 days, 30 days or this month, ending on the dashboard's day
import { useI18n } from 'vue-i18n';

defineProps({ modelValue: { type: String, required: true } });
defineEmits(['update:modelValue']);
const { t } = useI18n();
</script>

<style scoped>
.seg {
  height: 30px !important;
  border-color: var(--c-border-strong) !important;
}
.seg .v-btn {
  font-size: var(--fs-xs);
  min-width: 0;
}
</style>
