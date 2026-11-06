<template>
  <div class="empty">
    <div class="empty-icon"><v-icon :icon="icon" size="28" /></div>
    <div class="empty-title">{{ title }}</div>
    <p v-if="body" class="empty-body">{{ body }}</p>
    <slot />
  </div>
</template>

<script setup>
defineProps({
  icon: { type: String, default: 'mdi-inbox-outline' },
  title: { type: String, required: true },
  body: { type: String, default: '' },
});
</script>

<style scoped>
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: var(--sp-8) var(--sp-4);
}
.empty-icon {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--c-primary-soft);
  color: var(--c-primary);
  display: grid;
  place-items: center;
  margin-bottom: var(--sp-4);
}
.empty-title {
  font-size: var(--fs-lg);
  font-weight: 600;
  color: var(--c-navy);
}
.empty-body {
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
  max-width: 420px;
  margin: var(--sp-1) 0 var(--sp-4);
}
</style>
