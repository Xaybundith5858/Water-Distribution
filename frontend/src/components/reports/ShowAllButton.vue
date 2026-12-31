<template>
  <v-btn variant="tonal" color="primary" size="small" class="no-print" :append-icon="open ? 'mdi-chevron-up' : 'mdi-chevron-down'" :aria-expanded="open" @click="open = !open">
    {{ open ? t('common.showLess') : t('common.showAll', { n: qty(count) }) }}
  </v-btn>
</template>

<script setup>
// Opens a report table that is cut to its first rows (useLimit); filled so it is noticed next to the title
import { useI18n } from 'vue-i18n';
import { qty } from '@/utils/format';

const open = defineModel({ type: Boolean, required: true });
defineProps({ count: { type: Number, required: true } });
const { t } = useI18n();
</script>
