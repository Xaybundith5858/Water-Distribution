<template>
  <div class="range-bar no-print">
    <DateField v-model="model.from" :label="t('common.from')" :max="model.to" density="compact" hide-details class="rb-date" />
    <v-icon icon="mdi-arrow-right" size="16" class="rb-arrow" />
    <DateField v-model="model.to" :label="t('common.to')" :min="model.from" density="compact" hide-details class="rb-date" />
    <v-btn-toggle :model-value="active" density="compact" variant="outlined" divided color="primary" class="presets" @update:model-value="pick">
      <v-btn v-for="(r, key) in ranges" :key="key" :value="key" size="small">{{ t(`reports.preset.${key}`) }}</v-btn>
    </v-btn-toggle>
    <slot />
    <v-spacer />
    <v-btn variant="text" :prepend-icon="ICON.reset" :disabled="active === 'thisMonth'" @click="pick('thisMonth')">{{ t('common.reset') }}</v-btn>
  </div>
</template>

<script setup>
// Date range for a report: two dates, quick presets, and reset to this month. Reports reload as it changes.
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import DateField from '@/components/DateField.vue';
import { ICON } from '@/utils/icons';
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
.rb-date {
  flex: 0 1 170px;
  min-width: 150px;
}
.rb-arrow {
  color: var(--c-text-faint);
}
.presets {
  flex: none;
}
@media (max-width: 600px) {
  .rb-date {
    flex: 1 1 130px;
    min-width: 0;
  }
  .rb-arrow {
    display: none;
  }
  .presets {
    width: 100%;
    height: auto;
    overflow-x: auto;
  }
  /* finger-size targets: the four presets share the row, the reset button sits under them */
  .presets :deep(.v-btn) {
    flex: 1 0 auto;
    min-height: 44px;
  }
  .range-bar > :deep(.v-btn) {
    min-height: 44px;
  }
}
</style>
