<template>
  <v-card>
    <EmptyState icon="mdi-hammer-wrench" :title="t('placeholder.title')" :body="t('placeholder.body')" />
  </v-card>
</template>

<script setup>
import { useI18n } from 'vue-i18n';
import EmptyState from '@/components/EmptyState.vue';

const { t } = useI18n();
</script>
