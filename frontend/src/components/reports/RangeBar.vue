<template>
  <div class="filter-bar no-print">
    <v-text-field v-model="model.from" type="date" :label="t('common.from')" density="compact" hide-details />
    <v-text-field v-model="model.to" type="date" :label="t('common.to')" density="compact" hide-details />
    <v-btn-toggle :model-value="active" density="compact" variant="outlined" divided color="primary" class="presets" @update:model-value="pick">
      <v-btn v-for="(r, key) in ranges" :key="key" :value="key" size="small">{{ t(`reports.preset.${key}`) }}</v-btn>
    </v-btn-toggle>
    <v-spacer />
    <slot />
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { presets } from './period';

const model = defineModel({ type: Object, required: true });
const { t } = useI18n();
const ranges = presets();
const active = computed(() => Object.keys(ranges).find((k) => ranges[k].from === model.value.from && ranges[k].to === model.value.to) ?? null);

function pick(key) {
  if (key) Object.assign(model.value, ranges[key]);
}
</script>

<style scoped>
.presets {
  flex: none;
}
</style>
