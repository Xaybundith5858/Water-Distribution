<template>
  <div v-if="tanks" class="tank-swap">
    <div class="swap-row">
      <v-icon icon="mdi-water-outline" size="20" class="swap-icon" />
      <div class="swap-text">
        <div>{{ t('tanks.swapLine', { out: tanks.out, back: tanks.returned }) }}</div>
        <div class="text-muted held">{{ t('tanks.heldLine', { before: tanks.held_before, after: tanks.held_after }) }}</div>
        <HeldChange :tanks="tanks" class="mt-1" />
      </div>
      <!-- extra tanks with nothing handed back: the swap the system assumes would hide them, so one tap says "none" -->
      <v-btn v-if="tanks.returned > 0" variant="outlined" size="small" class="no-empties" @click="noEmpties">{{ t('tanks.noEmpties') }}</v-btn>
      <v-text-field
        :model-value="editing ? (typed ?? modelValue ?? tanks.returned) : tanks.returned"
        type="number"
        min="0"
        :max="tanks.held_before"
        inputmode="numeric"
        :label="t('tanks.returned')"
        density="compact"
        :readonly="!editing"
        :class="{ locked: !editing }"
        :prepend-inner-icon="editing ? undefined : 'mdi-lock-outline'"
        :hint="editing ? '' : t('tanks.returnedLocked')"
        :persistent-hint="!editing"
        hide-details="auto"
        :error-messages="over ? t('tanks.overHeldShort', { n: tanks.held_before }) : ''"
        class="back-input"
        @update:model-value="set"
      >
        <template #append-inner>
          <v-btn v-if="!editing" icon="mdi-pencil-outline" size="small" density="comfortable" variant="tonal" color="primary" :aria-label="t('tanks.editReturned')" :title="t('tanks.editReturned')" @click="startEdit" />
          <v-btn v-else icon="mdi-restore" size="small" density="comfortable" variant="text" :aria-label="t('tanks.autoReturned')" :title="t('tanks.autoReturned')" @click="useDefault" />
        </template>
      </v-text-field>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import HeldChange from './HeldChange.vue';

// Plant tanks on a bill: how many go out, empties back and what the customer then holds (the deposit is a
// line in the bill totals).
// v-model is tanks_returned: null means the default (swap up to what they hold), worked out by the server.
// Empties back cannot be more than the customer held before this bill: such a number stays in the box in red,
// is not sent (the bill would be refused), and `invalid` tells the form to hold the save.
const props = defineProps({ modelValue: { type: Number, default: null }, tanks: { type: Object, default: null } });
const emit = defineEmits(['update:modelValue', 'update:invalid']);
const { t } = useI18n();
// Locked on the system's swap (as many back as go out, up to what they hold) until ✎ is pressed
const editing = ref(props.modelValue !== null);
const typed = ref(null);
const over = computed(() => Number.isInteger(typed.value) && !!props.tanks && typed.value > props.tanks.held_before);

function set(v) {
  const n = Number(v);
  const value = v === '' || v === null || !Number.isInteger(n) || n < 0 ? null : n;
  typed.value = value;
  if (!over.value) emit('update:modelValue', value);
  emit('update:invalid', over.value);
}
function startEdit() {
  typed.value = props.tanks.returned;
  editing.value = true;
}
function noEmpties() {
  editing.value = true;
  set(0);
}
// Back to the system's swap: nothing is sent, the server works it out again
function useDefault() {
  typed.value = null;
  editing.value = false;
  emit('update:modelValue', null);
  emit('update:invalid', false);
}
// The form was reset (or another customer picked): forget what was typed and lock again
// (clearing the box while editing does the same: back to the swap)
watch(() => props.modelValue, (v) => {
  if (v === null && !over.value) {
    typed.value = null;
    editing.value = false;
  }
});
watch(over, (v) => emit('update:invalid', v));
onBeforeUnmount(() => emit('update:invalid', false));
</script>

<style scoped>
.tank-swap {
  margin: var(--sp-3) 0;
  padding: var(--sp-3) var(--sp-4);
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
}
.swap-row {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  flex-wrap: wrap;
}
.swap-icon {
  color: var(--c-primary);
}
.swap-text {
  flex: 1 1 180px;
  min-width: 0;
  font-size: var(--fs-sm);
}
.held {
  font-size: var(--fs-xs);
}
.back-input {
  flex: 0 0 190px;
}
@media (max-width: 600px) {
  .no-empties,
  .back-input {
    flex: 1 1 100%;
  }
  .no-empties {
    min-height: 44px;
  }
}
.locked :deep(.v-field) {
  background: var(--c-bg);
}
</style>
