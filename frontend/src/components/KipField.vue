<template>
  <!-- Whole-kip amount: reads "50,000" while typing too (the cursor stays after the same digit); emits digits only
       (a leading "-" is kept when signed). Works with v-model.number like a number field; slots pass through. -->
  <v-text-field
    v-bind="passAttrs"
    :model-value="pretty"
    type="text"
    inputmode="numeric"
    autocomplete="off"
    ref="field"
    @update:model-value="onInput"
  >
    <template v-for="(_, name) in $slots" #[name]="scope"><slot :name="name" v-bind="scope || {}" /></template>
  </v-text-field>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useAttrs } from 'vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ modelValue: { type: [String, Number], default: '' }, signed: { type: Boolean, default: false } });
const emit = defineEmits(['update:modelValue']);
// v-model.number's modifier must not reach the inner field: it would parseFloat "1,250" to 1 before we see it
const attrs = useAttrs();
const passAttrs = computed(() => {
  const { modelModifiers: _, ...rest } = attrs;
  return rest;
});
const raw = computed(() => (props.modelValue ?? '') === '' ? '' : String(props.modelValue));
const pretty = computed(() => (/^-?\d+$/.test(raw.value) ? raw.value.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : raw.value));

// The commas move as digits are typed: put the cursor back after the same number of digits
function keepCaret(e) {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || el.selectionStart == null) return;
  const n = el.value.slice(0, el.selectionStart).replace(/\D/g, '').length;
  // the field writes the new text after Vue's update: place the cursor on the next frame, once it is there
  nextTick(() => requestAnimationFrame(() => {
    let pos = 0;
    for (let seen = 0; pos < el.value.length && seen < n; pos += 1) if (/\d/.test(el.value[pos])) seen += 1;
    if (document.activeElement === el) el.setSelectionRange(pos, pos);
  }));
}

// on the real <input> (a listener on the Vuetify field does not reach it)
const field = ref(null);
let input = null;
onMounted(() => {
  input = field.value?.$el?.querySelector('input') ?? null;
  input?.addEventListener('input', keepCaret, true); // capture: read the cursor before the field's own handler moves it
});
onBeforeUnmount(() => input?.removeEventListener('input', keepCaret, true));

function onInput(v) {
  const s = String(v ?? '');
  const digits = s.replace(/\D/g, '');
  emit('update:modelValue', props.signed && s.trim().startsWith('-') ? `-${digits}` : digits);
}
</script>
