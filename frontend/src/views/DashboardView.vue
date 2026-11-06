<template>
  <div>
    <div class="page-head">
      <h1 class="page-title">{{ t('dashboard.greeting', { name: auth.displayName }) }}</h1>
      <div class="text-muted">{{ today }}</div>
    </div>

    <!-- No figures until real sales exist: never show placeholder numbers -->
    <v-card>
      <EmptyState icon="mdi-chart-line" :title="t('dashboard.emptyTitle')" :body="t('dashboard.emptyBody')" />
    </v-card>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '@/stores/auth';
import EmptyState from '@/components/EmptyState.vue';
import { formatLongDate } from '@/utils/date';

const { t, locale } = useI18n();
const auth = useAuthStore();

const today = computed(() => formatLongDate(new Date(), locale.value));
</script>

<style scoped>
.page-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--sp-2);
  margin-bottom: var(--sp-6);
}
</style>
