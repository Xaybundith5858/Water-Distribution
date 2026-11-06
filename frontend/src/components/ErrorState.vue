<template>
  <v-alert type="error" density="compact" icon="mdi-alert-circle-outline" class="error-state" role="alert">
    <div class="es-row">
      <span class="es-msg">{{ message }}</span>
      <v-btn v-if="onRetry" size="small" variant="outlined" color="error" prepend-icon="mdi-refresh" class="es-retry" @click="onRetry()">{{ t('common.retry') }}</v-btn>
    </div>
  </v-alert>
</template>

<script setup>
// A load that failed: the server's message and, when the page passes @retry, a button to load again.
// Save errors inside dialogs stay as plain alerts next to the form.
import { useI18n } from 'vue-i18n';

defineProps({
  message: { type: String, required: true },
  onRetry: { type: Function, default: null },
});
const { t } = useI18n();
</script>

<style scoped>
.es-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--sp-2) var(--sp-4);
}
.es-msg {
  min-width: 0;
}
.es-retry {
  flex: none;
}
</style>
