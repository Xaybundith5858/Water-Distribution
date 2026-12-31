<template>
  <!-- Entries that are allowed but look like a slip (a wrong year, ten times the usual tanks, the same expense
       twice): said in words before saving. A warning, not a block. -->
  <v-dialog v-model="open" max-width="440" persistent>
    <v-card>
      <DialogHeader :title="t('risk.title')" icon="mdi-alert-outline" tone="warning" @close="answer(false)" />
      <v-card-text class="pt-4">
        <p v-for="line in lines" :key="line" class="risk-line">{{ line }}</p>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="answer(true)">{{ t('risk.ok') }}</v-btn>
        <v-btn color="primary" variant="flat" autofocus @click="answer(false)">{{ t('repeat.back') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import DialogHeader from '@/components/DialogHeader.vue';

const { t } = useI18n();
const open = ref(false);
const lines = ref([]);
let resolve = null;

// Resolves true when saving may go on: nothing to say, or the person says it is right
function ask(list) {
  lines.value = [...new Set(list.filter(Boolean))];
  if (!lines.value.length) return Promise.resolve(true);
  open.value = true;
  return new Promise((r) => { resolve = r; });
}
function answer(yes) {
  open.value = false;
  resolve?.(yes);
  resolve = null;
}
defineExpose({ ask });
</script>

<style scoped>
.risk-line {
  margin: 0;
  padding: var(--sp-2) 0;
}
.risk-line + .risk-line {
  border-top: 1px solid var(--c-border);
}
</style>
