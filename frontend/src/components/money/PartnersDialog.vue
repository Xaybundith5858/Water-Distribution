<template>
  <v-dialog :model-value="modelValue" max-width="480" :fullscreen="xs" persistent @update:model-value="close">
    <v-card>
      <DialogHeader :title="t('split.partners')" :subtitle="t('split.partnersSub')" :icon="ICON.customer" :disabled="saving" @close="close" />
      <v-card-text class="pt-4">
        <v-alert v-if="error" type="error" density="compact" class="mb-3">{{ error }}</v-alert>
        <div v-for="(r, i) in rows" :key="r.key" class="row">
          <v-text-field v-model="r.name" class="name" :label="req(t('split.name'))" maxlength="120" :disabled="saving" :error-messages="check.msg(`name${i}`)" />
          <v-text-field v-model="r.pct" class="pct" :label="req(t('split.share'))" suffix="%" inputmode="decimal" :disabled="saving" :error-messages="check.msg(`pct${i}`)" />
          <v-btn v-if="rows.length > 1" :icon="ICON.close" variant="text" size="small" class="del" :aria-label="t('split.remove', { name: r.name })" :disabled="saving" @click="rows.splice(i, 1)" />
        </div>
        <div class="foot">
          <v-btn variant="text" color="primary" :prepend-icon="ICON.add" :disabled="saving || rows.length >= 20" @click="rows.push(blank())">{{ t('split.addPartner') }}</v-btn>
          <span class="num" :class="{ bad: check.tried.value && sum !== 10000 }">{{ t('split.sum', { n: percent(sum) }) }}</span>
        </div>
        <p v-if="check.msg('sum').length" class="bad" role="alert">{{ check.msg('sum')[0] }}</p>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" :disabled="saving" @click="close">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(submit)">{{ t('common.save') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDisplay } from 'vuetify';
import { api } from '@/api/http';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { useFormCheck, need } from '@/composables/useFormCheck';
import { req } from '@/utils/format';
import { ICON } from '@/utils/icons';
import { percent, toBp } from '@/utils/split';
import DialogHeader from '@/components/DialogHeader.vue';

const props = defineProps({ modelValue: Boolean, partners: { type: Array, required: true } });
const emit = defineEmits(['update:modelValue', 'saved']);
const { t } = useI18n();
const { xs } = useDisplay();
const notify = useNotifyStore();
const toMessage = useApiError();
const rows = ref([]);
const saving = ref(false);
const error = ref('');
let key = 0;
// First setup: two investors with half each (owner, 2026-12-30); only the names are left to type
const blank = (pct = '') => ({ key: ++key, id: null, name: '', pct });
const sum = computed(() => rows.value.reduce((s, r) => s + (toBp(r.pct) || 0), 0));
const check = useFormCheck(() => ({
  ...Object.fromEntries(rows.value.flatMap((r, i) => [
    [`name${i}`, need(r.name) || (rows.value.some((x, j) => j < i && x.name.trim() === r.name.trim()) && 'errors.PARTNER_TWICE')],
    [`pct${i}`, need(r.pct) || (toBp(r.pct) === null && 'percent')],
  ])),
  sum: rows.value.every((r) => toBp(r.pct) !== null) && sum.value !== 10000 && 'errors.SHARES_NOT_FULL',
}));

watch(() => props.modelValue, (open) => {
  if (!open) return;
  rows.value = props.partners.length ? props.partners.map((p) => ({ key: ++key, id: p.id, name: p.name, pct: String(p.share_bp / 100) })) : [blank('50'), blank('50')];
  error.value = '';
  check.reset();
});

async function submit() {
  saving.value = true;
  error.value = '';
  try {
    await api('/profit-splits/partners', { method: 'PUT', body: { partners: rows.value.map((r) => ({ id: r.id, name: r.name.trim(), share_bp: toBp(r.pct) })) } });
    notify.success(t('split.partnersSaved'));
    emit('saved');
    emit('update:modelValue', false);
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}
function close() {
  if (!saving.value) emit('update:modelValue', false);
}
</script>

<style scoped>
.row {
  display: flex;
  align-items: flex-start;
  gap: var(--sp-2);
}
.name {
  flex: 1 1 auto;
}
.pct {
  flex: 0 0 116px;
}
.del {
  margin-top: 0;
}
.foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2);
}
.bad {
  color: var(--c-error-strong);
}
</style>
