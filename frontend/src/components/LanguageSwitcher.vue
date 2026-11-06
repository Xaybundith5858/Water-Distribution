<template>
  <v-btn-toggle
    :model-value="locale"
    density="compact"
    variant="outlined"
    divided
    mandatory
    class="lang-toggle"
    :aria-label="t('common.language')"
    @update:model-value="setLocale"
  >
    <v-btn v-for="l in options" :key="l.value" :value="l.value" size="small">{{ l.label }}</v-btn>
  </v-btn-toggle>
</template>

<script setup>
import { useI18n } from 'vue-i18n';
import { setLocale } from '@/i18n';

const { t, locale } = useI18n();
const options = [
  { value: 'lo', label: 'ລາວ' },
  { value: 'th', label: 'ไทย' },
  { value: 'en', label: 'EN' },
];
</script>

<style scoped>
.lang-toggle {
  border-color: var(--c-border);
  height: 32px !important;
}
.lang-toggle :deep(.v-btn) {
  font-size: var(--fs-xs);
  min-width: 44px;
}
</style>
