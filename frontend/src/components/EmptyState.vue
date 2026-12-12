<template>
  <div class="empty" :class="{ compact }">
    <div class="empty-icon"><v-icon :icon="icon" size="28" /></div>
    <component :is="heading || 'div'" class="empty-title">{{ title }}</component>
    <p v-if="body" class="empty-body">{{ body }}</p>
    <div v-if="$slots.default" class="empty-acts" :class="{ 'after-body': body }"><slot /></div>
  </div>
</template>

<script setup>
defineProps({
  icon: { type: String, default: 'mdi-inbox-outline' },
  title: { type: String, required: true },
  body: { type: String, default: '' },
  compact: { type: Boolean, default: false },
  heading: { type: String, default: '' }, // e.g. 'h1' when the empty state is the whole page (404)
});
</script>

<style scoped>
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 40px var(--sp-4);
}
.empty.compact {
  padding: var(--sp-6) var(--sp-4);
}
.empty.compact .empty-icon {
  width: 44px;
  height: 44px;
  margin-bottom: var(--sp-3);
}
.empty.compact .empty-title {
  font-size: var(--fs-md);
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
  margin: 0;
  font-size: var(--fs-lg);
  font-weight: 600;
  color: var(--c-navy);
  line-height: 1.5;
}
.empty-acts {
  margin-top: var(--sp-4);
}
.empty-acts.after-body {
  margin-top: 0;
}
.empty-body {
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
  max-width: 420px;
  margin: var(--sp-1) 0 var(--sp-4);
}
</style>
