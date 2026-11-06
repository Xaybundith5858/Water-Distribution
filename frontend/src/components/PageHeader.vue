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
</style>
