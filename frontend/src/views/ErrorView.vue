<template>
  <v-card>
    <EmptyState :icon="kind === 'forbidden' ? 'mdi-lock-outline' : 'mdi-map-marker-question-outline'" :title="t(`error.${kind}`)" heading="h1">
      <v-btn color="primary" variant="flat" prepend-icon="mdi-home-outline" to="/">{{ t('error.back') }}</v-btn>
    </EmptyState>
  </v-card>
</template>

<script setup>
import { useI18n } from 'vue-i18n';
import EmptyState from '@/components/EmptyState.vue';

defineProps({ kind: { type: String, default: 'notFound' } });
const { t } = useI18n();
</script>
