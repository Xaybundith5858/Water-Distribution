<template>
  <v-dialog :model-value="modelValue" max-width="420" persistent @update:model-value="emit('update:modelValue', $event)">
    <v-card>
      <DialogHeader :title="title" icon="mdi-cash-check" tone="warning" @close="emit('update:modelValue', false)" />
      <v-card-text class="pt-4">
        <div v-for="(r, i) in rows" :key="i" class="row" :class="{ strong: r.strong }">
          <span>{{ r.label }}</span>
          <span class="num">{{ kip(r.amount) }} {{ t('common.kip') }}</span>
        </div>
        <p class="ask">{{ t('pay.confirmAsk') }}</p>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="emit('update:modelValue', false)">{{ t('pay.back') }}</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-check" autofocus @click="ok">{{ t('pay.confirmOk') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
// A last look before money is saved that leaves a debt: what was taken, out of what, and what stays owed.
// rows: [{ label, amount, strong }]
import { useI18n } from 'vue-i18n';
import { kip } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';

defineProps({ modelValue: Boolean, title: { type: String, default: '' }, rows: { type: Array, default: () => [] } });
const emit = defineEmits(['update:modelValue', 'confirm']);
const { t } = useI18n();

function ok() {
  emit('update:modelValue', false);
  emit('confirm');
}
</script>

<style scoped>
.row {
  display: flex;
  justify-content: space-between;
  gap: var(--sp-3);
  padding: var(--sp-1) 0;
}
.row.strong {
  font-weight: 600;
  color: var(--c-warning);
  border-top: 1px solid var(--c-border);
  margin-top: var(--sp-1);
  padding-top: var(--sp-2);
}
.ask {
  margin: var(--sp-3) 0 0;
  color: var(--c-text-muted);
  font-size: var(--fs-sm);
}
</style>
