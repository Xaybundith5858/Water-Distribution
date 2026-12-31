<template>
  <!-- A bill that leaves more (or fewer) plant tanks with the customer says so at a glance; a straight swap says nothing -->
  <v-chip v-if="tanks.net > 0" color="warning" variant="tonal" size="small" label prepend-icon="mdi-arrow-up">{{ t('tanks.heldMore', { n: tanks.net }) }}</v-chip>
  <v-chip v-else-if="tanks.net < 0" color="success" variant="tonal" size="small" label prepend-icon="mdi-arrow-down">{{ t('tanks.heldLess', { n: -tanks.net }) }}</v-chip>
</template>

<script setup>
import { useI18n } from 'vue-i18n';

defineProps({ tanks: { type: Object, required: true } }); // `tanks` of a sale quote
const { t } = useI18n();
</script>
