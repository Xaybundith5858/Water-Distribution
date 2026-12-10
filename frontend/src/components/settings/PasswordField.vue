<template>
  <v-text-field
    :model-value="modelValue"
    :label="label"
    :type="show ? 'text' : 'password'"
    :hint="t('users.passwordHint')"
    persistent-hint
    autocomplete="new-password"
    @update:model-value="(v) => emit('update:modelValue', v ?? '')"
  >
    <!-- a real button: 40px to tap, named for screen readers -->
    <template #append-inner>
      <v-btn :icon="show ? 'mdi-eye-off-outline' : 'mdi-eye-outline'" variant="text" size="small" class="pw-eye" :aria-label="t(show ? 'ux.hidePassword' : 'ux.showPassword')" :aria-pressed="show" @click="show = !show" />
    </template>
  </v-text-field>
</template>

<script setup>
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';

defineProps({ modelValue: { type: String, default: '' }, label: { type: String, required: true } });
const emit = defineEmits(['update:modelValue']);
const { t } = useI18n();
const show = ref(false);
</script>
