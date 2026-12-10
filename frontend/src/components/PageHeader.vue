<template>
  <div class="page-header">
    <div class="ph-text">
      <h1 class="page-title">{{ title }}</h1>
      <div v-if="subtitle" class="text-muted ph-sub">{{ subtitle }}</div>
    </div>
    <div class="ph-actions"><slot /></div>
  </div>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
});
</script>

<style scoped>
.page-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--sp-3);
  margin-bottom: var(--sp-5);
}
.ph-text {
  min-width: 0;
}
.ph-sub {
  font-size: var(--fs-sm);
  margin-top: 2px;
}
.ph-actions {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  flex-wrap: wrap;
}
/* Phones: the main button keeps its words, the others shrink to their icon so all fit one row.
   The words stay in the page for screen readers (visually hidden, not removed). */
@media (max-width: 599px) {
  .page-header {
    margin-bottom: var(--sp-4);
  }
  .ph-actions {
    width: 100%;
    flex-wrap: nowrap;
  }
  .ph-actions :deep(.v-btn:not(.bg-primary)) {
    min-width: 44px;
    padding: 0 10px;
  }
  .ph-actions :deep(.v-btn:not(.bg-primary) .v-btn__prepend) {
    margin: 0;
  }
  .ph-actions :deep(.v-btn:not(.bg-primary):has(.v-btn__prepend) .v-btn__content) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .ph-actions :deep(.v-btn.bg-primary) {
    order: 1;
    margin-left: auto;
  }
}
</style>
