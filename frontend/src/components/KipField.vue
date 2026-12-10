<template>
  <!-- Whole-kip amount: reads "50,000" when idle, plain digits while typing (no cursor jumps); emits digits only -->
  <v-text-field
    v-bind="$attrs"
    :model-value="focused ? raw : pretty"
    type="text"
    inputmode="numeric"
    autocomplete="off"
    @focus="focused = true"
    @blur="focused = false"
    @update:model-value="(v) => emit('update:modelValue', String(v ?? '').replace(/\D/g, ''))"
  />
</template>

<script setup>
import { computed, ref } from 'vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ modelValue: { type: [String, Number], default: '' } });
const emit = defineEmits(['update:modelValue']);
const focused = ref(false);
const raw = computed(() => (props.modelValue ?? '') === '' ? '' : String(props.modelValue));
const pretty = computed(() => (/^\d+$/.test(raw.value) ? raw.value.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : raw.value));
</script>
