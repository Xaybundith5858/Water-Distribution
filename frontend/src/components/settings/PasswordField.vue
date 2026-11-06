<template>
  <v-text-field
    :model-value="modelValue"
    :label="label"
    :type="show ? 'text' : 'password'"
    :append-inner-icon="show ? 'mdi-eye-off-outline' : 'mdi-eye-outline'"
    :hint="t('users.passwordHint')"
    persistent-hint
    autocomplete="new-password"
    @click:append-inner="show = !show"
    @update:model-value="(v) => emit('update:modelValue', v ?? '')"
  />
</template>

<script setup>
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';

defineProps({ modelValue: { type: String, default: '' }, label: { type: String, required: true } });
const emit = defineEmits(['update:modelValue']);
const { t } = useI18n();
const show = ref(false);
</script>
