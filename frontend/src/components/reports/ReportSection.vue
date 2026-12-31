<template>
  <section class="rsec">
    <header v-if="title || $slots.actions" class="rsec-head">
      <h2>{{ title }}<span v-if="sub" class="rsec-sub">{{ sub }}</span></h2>
      <div class="rsec-actions"><slot name="actions" /></div>
    </header>
    <div :class="{ 'rsec-pad': pad }"><slot /></div>
  </section>
</template>

<script setup>
// One block of a report: a white card with its own title, holding a chart or a table
defineProps({
  title: { type: String, default: '' },
  sub: { type: String, default: '' },
  pad: { type: Boolean, default: false },
});
</script>

<style scoped>
.rsec {
  background: var(--c-surface);
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
  overflow: hidden;
  min-width: 0;
}
.rsec-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  padding: var(--sp-3) var(--sp-4);
  border-bottom: 1px solid var(--c-border);
  min-height: 52px;
}
.rsec-head h2 {
  margin: 0;
  font-size: var(--fs-md);
  font-weight: 600;
  color: var(--c-navy);
}
.rsec-sub {
  font-weight: 400;
  color: var(--c-text-muted);
  font-size: var(--fs-sm);
  margin-left: var(--sp-2);
}
.rsec-actions {
  display: flex;
  gap: var(--sp-2);
  align-items: center;
}
.rsec-pad {
  padding: var(--sp-4);
}
.rsec :deep(.v-table) {
  border-radius: 0;
}
.rsec :deep(.v-table) th.sortable {
  cursor: pointer;
  user-select: none;
}
.rsec :deep(.v-table) th.sortable:hover {
  color: var(--c-text) !important;
}
.rsec :deep(.v-table) tfoot td {
  background: var(--c-surface-2);
}
</style>
