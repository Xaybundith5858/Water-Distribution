<template>
  <v-dialog :model-value="modelValue" max-width="440" @update:model-value="$emit('update:modelValue', $event)">
    <v-card>
      <DialogHeader :title="title" :icon="ICON.void" tone="error" :disabled="saving" @close="$emit('update:modelValue', false)" />
      <v-card-text>
        <p class="text-muted mb-4">{{ t('void.hint') }}</p>
        <v-alert v-if="error" type="error" density="compact" class="mb-3">{{ error }}</v-alert>
        <v-text-field v-model="reason" :label="`${t('void.reason')} *`" autofocus :disabled="saving" :error-messages="check.msg('reason')" @keyup.enter="check.submit(confirm)" />
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" :disabled="saving" @click="$emit('update:modelValue', false)">{{ t('common.cancel') }}</v-btn>
        <v-btn color="error" variant="flat" :loading="saving" @click="check.submit(confirm)">{{ t('void.confirm') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { useFormCheck, need } from '@/composables/useFormCheck';
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useApiError } from '@/composables/useApiError';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';

// action(reason) does the API call; the dialog shows its error and closes only on success
const props = defineProps({
  modelValue: Boolean,
  title: { type: String, required: true },
  action: { type: Function, required: true },
});
const emit = defineEmits(['update:modelValue', 'done']);
const { t } = useI18n();
const toMessage = useApiError();
const reason = ref('');
const saving = ref(false);
const error = ref('');
const check = useFormCheck(() => ({ reason: need(reason.value) }));

watch(() => props.modelValue, (open) => {
  if (open) {
    reason.value = '';
    error.value = '';
    check.reset();
  }
});

async function confirm() {
  if (!reason.value.trim() || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    const result = await props.action(reason.value.trim());
    emit('update:modelValue', false);
    emit('done', result);
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}
</script>
