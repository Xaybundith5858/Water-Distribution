<template>
  <!-- Whole-kip amount: reads "50,000" when idle, plain digits while typing (no cursor jumps); emits digits only
       (a leading "-" is kept when signed). Works with v-model.number like a number field; slots pass through. -->
  <v-text-field
    v-bind="$attrs"
    :model-value="focused ? raw : pretty"
    type="text"
    inputmode="numeric"
    autocomplete="off"
    @focus="focused = true"
    @blur="focused = false"
    @update:model-value="onInput"
  >
    <template v-for="(_, name) in $slots" #[name]="scope"><slot :name="name" v-bind="scope || {}" /></template>
  </v-text-field>
</template>

<script setup>
import { computed, ref } from 'vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ modelValue: { type: [String, Number], default: '' }, signed: { type: Boolean, default: false } });
const emit = defineEmits(['update:modelValue']);
const focused = ref(false);
const raw = computed(() => (props.modelValue ?? '') === '' ? '' : String(props.modelValue));
const pretty = computed(() => (/^-?\d+$/.test(raw.value) ? raw.value.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : raw.value));

function onInput(v) {
  const s = String(v ?? '');
  const digits = s.replace(/\D/g, '');
  emit('update:modelValue', props.signed && s.trim().startsWith('-') ? `-${digits}` : digits);
}
</script>
